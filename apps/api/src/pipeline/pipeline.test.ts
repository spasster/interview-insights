import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { PrismaPg } from '@prisma/adapter-pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { prepareInterview } from '../core/prepare.js';
import { env } from '../env.js';
import { PrismaClient } from '../generated/prisma/client.js';
import { prismaLlmStore } from '../llm/factory.js';
import { LlmClient } from '../llm/llm.client.js';
import { MockProvider, type MockFailure } from '../llm/mock.provider.js';
import { FatalLlmError, type LlmProvider, type ProviderRequest } from '../llm/types.js';
import { Pipeline } from './pipeline.js';
import { extractionSchema, themesSchema } from './schemas.js';

// Интеграционный тест: нужна база из `docker compose up -d postgres`.
const DEMO = join(import.meta.dirname, '../../../../demo/disco-ege/interviews');
const db = new PrismaClient({ adapter: new PrismaPg({ connectionString: env.DATABASE_URL }) });
const studyIds: string[] = [];

async function makeStudy(files = 2) {
  const study = await db.study.create({
    data: { title: 'test', goal: 'тест', hypotheses: { create: [{ code: 'H1', text: 'гипотеза' }] } },
  });
  studyIds.push(study.id);
  for (const f of readdirSync(DEMO).sort().slice(0, files)) {
    const p = await prepareInterview(f, readFileSync(join(DEMO, f)));
    await db.interview.create({
      data: { studyId: study.id, filename: f, format: p.format, title: p.title, turns: p.turns as object[], interviewer: p.interviewer, pii: p.pii },
    });
  }
  return study;
}

const noSleep = { sleep: async () => {} };
// Уникальный «шум» в промпте отключает кеш между тестами: каждый тест реально зовёт провайдера.
const salted = (p: LlmProvider, salt: string): LlmProvider => ({
  name: `${p.name}-${salt}`,
  model: p.model,
  complete: (req: ProviderRequest, s: AbortSignal) => p.complete(req, s),
});

beforeAll(async () => {
  await db.$connect();
});
afterAll(async () => {
  await db.study.deleteMany({ where: { id: { in: studyIds } } });
  await db.$disconnect();
});

describe('pipeline с mock-LLM', () => {
  it('проходит целиком: выдуманные цитаты отброшены, темы и гипотезы есть', async () => {
    const study = await makeStudy();
    const llm = new LlmClient(salted(new MockProvider(), `ok-${Date.now()}`), prismaLlmStore(db), noSleep);
    const pipeline = new Pipeline(db, llm);
    const run = await pipeline.createRun(study.id);
    await pipeline.execute(run.id);

    const done = await db.run.findUniqueOrThrow({ where: { id: run.id }, include: { steps: true } });
    if (done.status !== 'done') console.error('STEPS', JSON.stringify(done.steps.map((s) => [s.name.slice(0, 10), s.status, s.error])));
    expect(done.status).toBe('done');
    expect(done.steps.every((s) => s.status === 'done')).toBe(true);

    const obs = await db.observation.findMany({ where: { runId: run.id } });
    const fake = obs.filter((o) => o.quote.includes('не хватает мотивации'));
    expect(fake.length).toBeGreaterThan(0);
    expect(fake.every((o) => o.quoteStatus === 'not_found')).toBe(true);
    expect(obs.filter((o) => o.quoteStatus === 'exact').length).toBeGreaterThan(5);

    const themes = await db.theme.findMany({ where: { runId: run.id }, include: { observations: { include: { observation: true } } } });
    expect(themes.length).toBeGreaterThan(0);
    // В темы попадают только проверенные цитаты
    expect(themes.flatMap((t) => t.observations).every((x) => x.observation.quoteStatus === 'exact')).toBe(true);
    expect(await db.hypothesisResult.count({ where: { runId: run.id } })).toBe(1);

    const calls = await db.llmCall.findMany({ where: { runId: run.id } });
    expect(calls.every((c) => c.ok)).toBe(true);
  });

  it.each([true, false])('маскирует бриф и оставляет сомнительные цитаты только на проверку (есть точные: %s)', async (hasExact) => {
    const study = await makeStudy(0);
    await db.study.update({
      where: { id: study.id },
      data: { title: 'Пилот pilot@example.com', goal: hasExact ? null : 'Пилот goal@example.com' },
    });
    await db.hypothesis.updateMany({ where: { studyId: study.id }, data: { text: 'Пишут на team@example.com' } });
    const text = 'Я не хочу платить за подписку каждый месяц. Занимаюсь два раза в неделю.';
    await db.interview.create({
      data: {
        studyId: study.id, filename: 'personal-file.txt', format: 'txt', interviewer: 'Спикер 1',
        turns: [{ index: 0, speaker: 'Спикер 2', start: 5, text }], pii: {},
      },
    });
    const prompts: string[] = [];
    const provider: LlmProvider = {
      name: `review-${study.id}`,
      model: 'mock',
      async complete(req) {
        prompts.push(req.prompt);
        if (req.schema === extractionSchema) {
          const observations = [{ turn: 0, type: 'need', quote: 'хочу платить за подписку каждый месяц', summary: 'Потеряно отрицание' }];
          if (hasExact) observations.push({ turn: 0, type: 'behavior', quote: 'Занимаюсь два раза в неделю', summary: 'Частота занятий' });
          return { data: { observations } };
        }
        if (req.schema === themesSchema)
          return { data: { themes: [{ title: 'Занятия', description: 'Частота', observationIds: ['o1', 'o1'] }] } };
        return { data: req.mock() };
      },
    };
    const pipeline = new Pipeline(db, new LlmClient(provider, prismaLlmStore(db), noSleep));
    const run = await pipeline.createRun(study.id);
    await pipeline.execute(run.id);

    expect(prompts).toHaveLength(hasExact ? 3 : 1);
    expect(prompts.join(' ')).not.toMatch(/example\.com|personal-file/);
    expect(prompts[0]).toContain('Пилот [ПОЧТА]');
    expect(prompts[0]).toContain('Пишут на [ПОЧТА]');
    expect(prompts.slice(1).join(' ')).not.toMatch(/Потеряно отрицание|хочу платить/);
    if (hasExact) expect(prompts[2]).toContain('Всего интервью в разборе: 1');
    const result = await db.run.findUniqueOrThrow({
      where: { id: run.id }, include: { observations: true, themes: { include: { observations: true } }, hypotheses: true },
    });
    expect(result.status).toBe('done');
    expect(result.observations.some((o) => o.quoteStatus === 'fuzzy')).toBe(true);
    const exactIds = result.observations.filter((o) => o.quoteStatus === 'exact').map((o) => o.id);
    expect(exactIds).toHaveLength(hasExact ? 1 : 0);
    expect(result.themes.flatMap((t) => t.observations.map((o) => o.observationId))).toEqual(exactIds);
    expect(result.hypotheses[0]?.supportIds).toEqual(exactIds);
    if (!hasExact) expect(result.hypotheses[0]?.verdict).toBe('no_data');
  });

  it('переживает 429 и мусорный JSON: повторяет и доходит до конца', async () => {
    const study = await makeStudy(1);
    const failures: MockFailure[] = ['rate_limit', 'garbage', 'rate_limit'];
    const llm = new LlmClient(salted(new MockProvider(failures), `flaky-${Date.now()}`), prismaLlmStore(db), noSleep);
    const pipeline = new Pipeline(db, llm);
    const run = await pipeline.createRun(study.id);
    await pipeline.execute(run.id);

    expect((await db.run.findUniqueOrThrow({ where: { id: run.id } })).status).toBe('done');
    const failed = await db.llmCall.findMany({ where: { runId: run.id, ok: false } });
    expect(failed.map((c) => c.error)).toEqual(expect.arrayContaining([expect.stringContaining('429'), expect.stringContaining('схему')]));
  });

  it('падение одного интервью даёт частичный отчёт, а продолжение доделывает прогон', async () => {
    const study = await makeStudy(2);
    const interviews = await db.interview.findMany({ where: { studyId: study.id }, orderBy: { createdAt: 'asc' } });
    const broken = interviews[1]!.title!;
    let fail = true;
    const mock = new MockProvider();
    const provider: LlmProvider = {
      name: `fatal-${Date.now()}`,
      model: 'mock',
      complete: (req, s) => {
        if (fail && req.prompt.includes(broken)) throw new FatalLlmError('нет доступа');
        return mock.complete(req);
      },
    };
    const pipeline = new Pipeline(db, new LlmClient(provider, prismaLlmStore(db), noSleep));
    const run = await pipeline.createRun(study.id);
    await pipeline.execute(run.id);

    let state = await db.run.findUniqueOrThrow({ where: { id: run.id }, include: { steps: true } });
    expect(state.status).toBe('partial');
    expect(state.steps.find((s) => s.name === `extract:${interviews[1]!.id}`)).toMatchObject({ status: 'failed', error: 'нет доступа' });
    expect(state.steps.find((s) => s.name === 'themes')!.status).toBe('done');

    fail = false;
    await pipeline.resetFailed(run.id);
    await pipeline.execute(run.id);
    state = await db.run.findUniqueOrThrow({ where: { id: run.id }, include: { steps: true } });
    expect(state.status).toBe('done');
    // Уже готовое первое интервью не перезапускалось
    expect(state.steps.find((s) => s.name === `extract:${interviews[0]!.id}`)!.attempts).toBe(1);
  });

  it('воркер исчерпал повторы: прогон помечается упавшим и продолжается', async () => {
    const study = await makeStudy(1);
    const llm = new LlmClient(salted(new MockProvider(), `crash-${Date.now()}`), prismaLlmStore(db), noSleep);
    const pipeline = new Pipeline(db, llm);
    const run = await pipeline.createRun(study.id);
    // Воркер взял задачу и упал вне шагов: статус остался «идёт»
    await db.run.update({ where: { id: run.id }, data: { status: 'running' } });

    await pipeline.markCrashed(run.id, 'воркер не смог закончить разбор');
    expect(await db.run.findUniqueOrThrow({ where: { id: run.id } })).toMatchObject({ status: 'failed', error: 'воркер не смог закончить разбор' });

    await pipeline.resetFailed(run.id);
    await pipeline.execute(run.id);
    expect((await db.run.findUniqueOrThrow({ where: { id: run.id } })).status).toBe('done');
    // Готовый прогон поздняя ошибка воркера не портит
    await pipeline.markCrashed(run.id, 'поздняя ошибка');
    expect((await db.run.findUniqueOrThrow({ where: { id: run.id } })).status).toBe('done');
  });

  it('в темы модель получает номера интервью И1..ИN как в отчёте', async () => {
    const study = await makeStudy(2);
    const prompts: string[] = [];
    const mock = new MockProvider();
    const provider: LlmProvider = {
      name: `labels-${Date.now()}`,
      model: 'mock',
      complete: (req) => {
        prompts.push(req.prompt);
        return mock.complete(req);
      },
    };
    const pipeline = new Pipeline(db, new LlmClient(provider, prismaLlmStore(db), noSleep));
    const run = await pipeline.createRun(study.id);
    await pipeline.execute(run.id);
    const themesPrompt = prompts.find((p) => p.includes('Наблюдения (id'))!;
    const labels = new Set(themesPrompt.match(/\| И\d+ \|/g));
    expect([...labels].sort()).toEqual(['| И1 |', '| И2 |']);
  });
});

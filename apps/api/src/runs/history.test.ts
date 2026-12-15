import { ConflictException, ForbiddenException, NotFoundException } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { afterAll, describe, expect, it, vi } from 'vitest';
import { env } from '../env.js';
import { createLlmClient } from '../llm/factory.js';
import { Pipeline } from '../pipeline/pipeline.js';
import { PrismaService } from '../prisma.service.js';
import { StudiesService } from '../studies/studies.service.js';
import { RunsService } from './runs.service.js';

const demo = join(import.meta.dirname, '../../../../demo/disco-ege/interviews');
const files = readdirSync(demo).sort().map((name) => ({
  originalname: name, buffer: readFileSync(join(demo, name)),
} as Express.Multer.File));

// Только вызовы к тестовому Postgres. Внешнюю очередь и LLM не используем.
Object.assign(env, { LLM_PROVIDER: 'mock', ALLOW_MOCK: true, RUN_PASSWORD: '' });
const db = new PrismaService();
const studies = new StudiesService(db);
const runs = new RunsService(db, { add: vi.fn() } as never);
const pipeline = new Pipeline(db, createLlmClient(db));
const studyIds: string[] = [];

async function createStudy() {
  const study = await studies.create({ title: `Проверка истории ${randomUUID()}`, hypotheses: ['Тест'] });
  studyIds.push(study.id);
  return study.id;
}

afterAll(async () => {
  await db.study.deleteMany({ where: { id: { in: studyIds } } });
  await db.$disconnect();
});

describe('история исследований', () => {
  it('узнаёт дубликаты внутри запроса и после переименования, не теряет остальные файлы', async () => {
    const id = await createStudy();
    const copy = { ...files[0]!, originalname: 'другое имя.txt' };
    const result = await studies.upload(id, [files[0]!, copy, files[1]!]);
    expect(result.map((r) => r.ok)).toEqual([true, false, true]);
    expect(result[1]?.error).toContain('И1');
    expect((await studies.upload(id, [copy]))[0]?.error).toContain('И1');
    const parallel = await Promise.all([studies.upload(id, [files[2]!]), studies.upload(id, [files[2]!])]);
    expect(parallel.flat().filter((r) => r.ok)).toHaveLength(1);
    expect((await studies.get(id)).interviews).toHaveLength(3);
  });

  it('фиксирует состав при запуске, блокирует только источники отчёта, удаляет кеш вместе с исследованием', async () => {
    const id = await createStudy();
    const [one] = await studies.upload(id, files.slice(0, 2));
    const run = await runs.start(id);
    await expect(studies.setInterviewer(one!.interviewId!, 'Спикер 2')).rejects.toThrow(ConflictException);
    await expect(studies.removeInterview(one!.interviewId!)).rejects.toThrow(ConflictException);
    await pipeline.execute(run.id);
    const before = await runs.get(run.id);
    expect(before.status).toBe('done');
    expect(before.hypotheses[0]?.count.total).toBe(2);
    const [extra] = await studies.upload(id, [files[2]!]);
    expect((await studies.get(id)).interviews.map((i) => i.locked)).toEqual([true, true, false]);
    const after = await runs.get(run.id);
    expect(after.hypotheses).toEqual(before.hypotheses);
    expect(after.steps.filter((s) => s.interview).map((s) => s.interview?.n)).toEqual([1, 2]);
    await studies.removeInterview(extra!.interviewId!);
    const calls = await db.llmCall.findMany({ where: { runId: run.id }, select: { id: true } });
    expect(calls.length).toBeGreaterThan(0);
    await studies.remove(id);
    expect(await db.llmCall.count({ where: { id: { in: calls.map((c) => c.id) } } })).toBe(0);
  });

  it('отделяет старые похожие фразы, пересчитывает темы и гипотезы после исключения и возврата', async () => {
    const id = await createStudy();
    await studies.upload(id, files.slice(0, 3));
    const run = await runs.start(id);
    await pipeline.execute(run.id);
    const before = await runs.get(run.id);
    const [a, b] = before.hypotheses[0]!.support;
    expect(a!.speaker).toBe('Спикер 2');
    // У старых разборов на fuzzy могла ссылаться и гипотеза, и тема.
    await db.observation.update({ where: { id: a!.id }, data: { quoteStatus: 'fuzzy', quote: 'Похожая фраза' } });
    await expect(runs.setExcluded(run.id, a!.id, true)).rejects.toThrow(NotFoundException);
    await runs.setExcluded(run.id, b!.id, true);
    const changed = await runs.get(run.id);
    expect(changed.review).toMatchObject([{ id: a!.id, quote: a!.quote, modelQuote: 'Похожая фраза' }]);
    expect(changed.excluded).toMatchObject([{ id: b!.id }]);
    expect(changed.stats.exact).toBe(before.stats.exact - 1);
    expect(changed.hypotheses[0]?.count.forN).toBe(0);
    expect(changed.hypotheses[0]?.excludedFrom).toEqual([b!.interview!.n]);
    const active = [...changed.themes.flatMap((t) => t.observations), ...changed.unthemed];
    expect(active.some((o) => o.id === a!.id || o.id === b!.id)).toBe(false);
    await runs.setExcluded(run.id, b!.id, false);
    expect((await runs.get(run.id)).hypotheses[0]?.support).toMatchObject([{ id: b!.id }]);
    const theme = before.themes.find((t) => t.observations.some((o) => o.id === b!.id))!;
    expect(theme).toMatchObject({ respondentCount: 3, isSignal: false });
    for (const o of theme.observations.filter((o) => o.interview?.id === b!.interview?.id && o.id !== a!.id))
      await runs.setExcluded(run.id, o.id, true);
    const after = await runs.get(run.id);
    expect(after.themes.find((t) => t.id === theme.id)).toMatchObject({ respondentCount: 2, isSignal: true });
    await db.study.update({ where: { id }, data: { isDemo: true } });
    await expect(runs.setExcluded(run.id, b!.id, true)).rejects.toThrow(ForbiddenException);
  });
});

import { chunkTurns } from '../core/chunk.js';
import { maskPii } from '../core/mask.js';
import { normalize, verifyQuote, type QuoteStatus } from '../core/quotes.js';
import type { Turn } from '../core/types.js';
import { byCode } from '../core/verdict.js';
import type { Prisma, PrismaClient } from '../generated/prisma/client.js';
import { loadPrompt, type LlmClient } from '../llm/llm.client.js';
import { extractionSchema, hypothesesSchema, themesSchema, type Extraction } from './schemas.js';

const MAX_OBS_PER_CHUNK = 12;
const EXTRACT_CONCURRENCY = 3;
/** Тема меньше чем из стольких интервью — «сигнал», а не паттерн. */
export const SIGNAL_BELOW = 3;
const TYPE_RU = { pain: 'боль', need: 'потребность', behavior: 'поведение' } as const;

type InterviewRow = { id: string; title: string | null; turns: unknown; interviewer: string };
type Hypothesis = { id: string; code: string; text: string };

/**
 * Шаги прогона: extract:<интервью> для каждого интервью → themes → hypotheses.
 * Каждый шаг сначала удаляет свои прошлые результаты, поэтому его можно безопасно повторить,
 * а прогон — продолжить с первого невыполненного шага.
 */
export class Pipeline {
  constructor(
    private readonly db: PrismaClient,
    private readonly llm: LlmClient,
  ) {}

  async createRun(studyId: string, db: Prisma.TransactionClient = this.db) {
    const interviews = await db.interview.findMany({ where: { studyId }, orderBy: [{ createdAt: 'asc' }, { id: 'asc' }], select: { id: true } });
    const names = [...interviews.map((i) => `extract:${i.id}`), 'themes', 'hypotheses'];
    return db.run.create({
      data: {
        studyId,
        provider: this.llm.provider.name,
        model: this.llm.provider.model,
        steps: { create: names.map((name, order) => ({ name, order })) },
      },
    });
  }

  async execute(runId: string): Promise<void> {
    const run = await this.db.run.findUniqueOrThrow({
      where: { id: runId },
      include: { study: { include: { hypotheses: { orderBy: { code: 'asc' } }, interviews: true } }, steps: { orderBy: { order: 'asc' } } },
    });
    // Модель пишем здесь, а не при создании: прогон создаёт API, а разбирает воркер, и .env у них может отличаться.
    await this.db.run.update({
      where: { id: runId },
      data: { status: 'running', error: null, provider: this.llm.provider.name, model: this.llm.provider.model },
    });

    // В брифе тоже встречаются имена и контакты. Скрываем их во всех запросах к модели.
    const goal = maskPii(run.study.goal || run.study.title).text;
    const hypotheses = run.study.hypotheses.sort(byCode);
    const brief = hypotheses.map((h) => `${h.code}. ${maskPii(h.text).text}`).join('\n') || '—';
    const interviewIds = run.steps.filter((s) => s.name.startsWith('extract:')).map((s) => s.name.slice('extract:'.length));
    const pending = run.steps.filter((s) => s.status !== 'done' && s.status !== 'skipped');
    // Интервью разбираются параллельно (до EXTRACT_CONCURRENCY), темы и гипотезы — после всех.
    const extracts = pending.filter((s) => s.name.startsWith('extract:'));
    await pool(extracts, EXTRACT_CONCURRENCY, (step) =>
      this.runStep(step, async () => {
        const interview = run.study.interviews.find((i) => i.id === step.name.slice('extract:'.length));
        if (!interview) return null;
        return this.extract(runId, goal, brief, interview);
      }),
    );
    for (const step of pending.filter((s) => !s.name.startsWith('extract:'))) {
      const extracted = await this.db.runStep.count({ where: { runId, name: { startsWith: 'extract:' }, status: 'done' } });
      if (extracted === 0) {
        await this.db.runStep.update({ where: { id: step.id }, data: { status: 'failed', error: 'Ни одно интервью не разобрано' } });
        continue;
      }
      await this.runStep(step, () =>
        step.name === 'themes' ? this.themes(runId, interviewIds, goal) : this.hypotheses(runId, interviewIds, hypotheses, brief),
      );
    }

    const steps = await this.db.runStep.findMany({ where: { runId } });
    const failed = steps.filter((s) => s.status === 'failed');
    const coreFailed = failed.some((s) => s.name === 'themes');
    const status = failed.length === 0 ? 'done' : coreFailed ? 'failed' : 'partial';
    await this.db.run.update({
      where: { id: runId },
      data: { status, finishedAt: new Date(), error: failed.length ? `Не выполнено шагов: ${failed.length}` : null },
    });
  }

  /** null от шага — пропустить (например, интервью удалили после старта). */
  private async runStep(step: { id: string }, work: () => Promise<object | null>) {
    await this.db.runStep.update({
      where: { id: step.id },
      data: { status: 'running', attempts: { increment: 1 }, startedAt: new Date(), error: null },
    });
    try {
      const meta = await work();
      await this.db.runStep.update({
        where: { id: step.id },
        data: meta ? { status: 'done', meta, finishedAt: new Date() } : { status: 'skipped', error: 'Интервью удалено', finishedAt: new Date() },
      });
    } catch (e) {
      // Падение одного интервью не роняет прогон: остальные разберутся, отчёт будет частичным.
      await this.db.runStep.update({ where: { id: step.id }, data: { status: 'failed', error: (e as Error).message, finishedAt: new Date() } });
    }
  }

  /** Воркер исчерпал повторы вне шагов (например, пропала база): без этого прогон навсегда остался бы «идёт». */
  async markCrashed(runId: string, error: string) {
    await this.db.run.updateMany({
      where: { id: runId, status: { in: ['queued', 'running'] } },
      data: { status: 'failed', finishedAt: new Date(), error },
    });
  }

  /** Сбросить упавшие шаги, чтобы продолжить прогон с места падения. */
  async resetFailed(runId: string) {
    const failedExtract = await this.db.runStep.count({ where: { runId, status: 'failed', name: { startsWith: 'extract:' } } });
    await this.db.runStep.updateMany({ where: { runId, status: 'failed' }, data: { status: 'pending', error: null } });
    // Появятся новые наблюдения — темы и гипотезы надо пересобрать.
    if (failedExtract > 0)
      await this.db.runStep.updateMany({ where: { runId, name: { in: ['themes', 'hypotheses'] } }, data: { status: 'pending', error: null } });
    await this.db.run.update({ where: { id: runId }, data: { status: 'queued', finishedAt: null, error: null } });
  }

  private async extract(runId: string, goal: string, brief: string, interview: InterviewRow) {
    const turns = interview.turns as Turn[];
    const respondents = [...new Set(turns.map((t) => t.speaker))].filter((s) => s !== interview.interviewer);
    const label = (s: string) =>
      s === interview.interviewer ? 'Интервьюер' : respondents.length === 1 ? 'Респондент' : `Респондент ${respondents.indexOf(s) + 1}`;

    const counts: Record<QuoteStatus, number> = { exact: 0, fuzzy: 0, interviewer: 0, not_found: 0 };
    const rows = new Map<string, Prisma.ObservationCreateManyInput>();
    const chunks = chunkTurns(turns);

    for (const [ci, chunk] of chunks.entries()) {
      const { system, prompt } = loadPrompt('extract', {
        goal,
        hypotheses: brief,
        title: interview.title ?? 'без заголовка',
        transcript: chunk.map((t) => `[${t.index}] ${label(t.speaker)}: ${t.text}`).join('\n'),
      });
      const out = await this.llm.generate({
        runId,
        step: `extract:${interview.id}:${ci}`,
        system,
        prompt,
        schema: extractionSchema,
        maxTokens: 8000,
        mock: () => mockExtraction(chunk, interview.interviewer),
      });

      for (const o of out.observations.slice(0, MAX_OBS_PER_CHUNK)) {
        const m = verifyQuote(o.quote, turns, interview.interviewer, o.turn);
        // Куски перекрываются — одна и та же цитата могла прийти дважды.
        const key = m.turnIndex !== undefined ? `${m.turnIndex}:${m.start}` : `x:${normalize(o.quote).norm}`;
        const previous = rows.get(key);
        if (previous && !(previous.quoteStatus === 'fuzzy' && m.status === 'exact')) continue;
        if (previous) counts[previous.quoteStatus]--;
        counts[m.status]++;
        rows.set(key, {
          runId,
          interviewId: interview.id,
          turnIndex: m.turnIndex ?? null,
          quote: o.quote,
          summary: o.summary,
          type: o.type,
          quoteStatus: m.status,
          score: m.score,
          start: m.start ?? null,
          end: m.end ?? null,
        });
      }
    }

    await this.db.$transaction([
      this.db.observation.deleteMany({ where: { runId, interviewId: interview.id } }),
      this.db.observation.createMany({ data: [...rows.values()] }),
    ]);
    return { chunks: chunks.length, ...counts };
  }

  private async observationList(runId: string, interviewIds: string[]) {
    // Похожие фразы показываем для проверки, но не даём модели строить на них выводы.
    const obs = await this.db.observation.findMany({
      where: { runId, quoteStatus: 'exact' },
      orderBy: [{ interviewId: 'asc' }, { turnIndex: 'asc' }],
    });
    // Короткие id вместо cuid: меньше токенов и меньше шансов, что модель исказит id.
    const refs = obs.map((o, i) => ({ ref: `o${i + 1}`, obs: o }));
    const text = refs
      .map(({ ref, obs: o }) => `${ref} | И${interviewIds.indexOf(o.interviewId) + 1} | ${TYPE_RU[o.type]} | ${o.summary} | «${o.quote}»`)
      .join('\n');
    const byRef = new Map(refs.map((r) => [r.ref, r.obs]));
    return { text, byRef, refs };
  }

  private async themes(runId: string, interviewIds: string[], goal: string) {
    const { text, byRef, refs } = await this.observationList(runId, interviewIds);
    if (!refs.length) {
      await this.db.theme.deleteMany({ where: { runId } });
      return { themes: 0, droppedIds: 0 };
    }
    const { system, prompt } = loadPrompt('themes', { goal, observations: text });
    const out = await this.llm.generate({
      runId,
      step: 'themes',
      system,
      prompt,
      schema: themesSchema,
      mock: () => mockThemes(refs.map((r) => ({ ref: r.ref, type: r.obs.type }))),
    });

    const used = new Set<string>();
    const themes = out.themes
      .map((t) => {
        // Код, а не модель, решает, какие id настоящие и сколько за темой интервью.
        const ids = [...new Set(t.observationIds)].filter((id) => byRef.has(id) && !used.has(id));
        ids.forEach((id) => used.add(id));
        const obs = ids.map((id) => byRef.get(id)!);
        const respondentCount = new Set(obs.map((o) => o.interviewId)).size;
        return { ...t, obs, respondentCount };
      })
      .filter((t) => t.obs.length > 0)
      .sort((a, b) => b.respondentCount - a.respondentCount);

    await this.db.$transaction([
      this.db.theme.deleteMany({ where: { runId } }),
      ...themes.map((t, order) =>
        this.db.theme.create({
          data: {
            runId,
            title: t.title,
            description: t.description,
            respondentCount: t.respondentCount,
            isSignal: t.respondentCount < SIGNAL_BELOW,
            order,
            observations: { create: t.obs.map((o) => ({ observationId: o.id })) },
          },
        }),
      ),
    ]);
    return { themes: themes.length, droppedIds: out.themes.flatMap((t) => t.observationIds).filter((id) => !byRef.has(id)).length };
  }

  private async hypotheses(runId: string, interviewIds: string[], hypotheses: Hypothesis[], brief: string) {
    if (!hypotheses.length) return { hypotheses: 0 };
    const { text, byRef } = await this.observationList(runId, interviewIds);
    const { system, prompt } = loadPrompt('hypotheses', {
      hypotheses: brief,
      total: String(interviewIds.length),
      observations: text,
    });
    const out = byRef.size ? await this.llm.generate({
      runId,
      step: 'hypotheses',
      system,
      prompt,
      schema: hypothesesSchema,
      mock: () => ({
        results: hypotheses.map((h, i) => ({
          code: h.code,
          verdict: i === 0 ? ('supported' as const) : ('no_data' as const),
          rationale: 'mock',
          supportIds: i === 0 ? [...byRef.keys()].slice(0, 2) : [],
          refuteIds: [],
        })),
      }),
    }) : { results: [] };
    const toIds = (refs: string[]) => [...new Set(refs.filter((r) => byRef.has(r)).map((r) => byRef.get(r)!.id))];

    await this.db.$transaction([
      this.db.hypothesisResult.deleteMany({ where: { runId } }),
      ...hypotheses.map((h) => {
        const r = out.results.find((x) => x.code === h.code);
        return this.db.hypothesisResult.create({
          data: {
            runId,
            hypothesisId: h.id,
            verdict: r?.verdict ?? 'no_data',
            rationale: r?.rationale ?? (byRef.size ? 'Модель не дала ответа по этой гипотезе' : 'Нет дословных цитат для проверки гипотезы'),
            supportIds: toIds(r?.supportIds ?? []),
            refuteIds: toIds(r?.refuteIds ?? []),
          },
        });
      }),
    ]);
    return { hypotheses: hypotheses.length };
  }
}

/** Правдоподобный ответ без LLM: первые слова реплик респондента + одна выдуманная цитата. */
export function mockExtraction(chunk: Turn[], interviewer: string): Extraction {
  const types = ['pain', 'need', 'behavior'] as const;
  const resp = chunk.filter((t) => t.speaker !== interviewer && t.text.split(' ').length >= 6).slice(0, 4);
  return {
    observations: [
      ...resp.map((t, i) => ({
        turn: t.index,
        quote: t.text.split(' ').slice(0, 8).join(' '),
        type: types[i % 3]!,
        summary: `Наблюдение по реплике ${t.index}`,
      })),
      { turn: resp[0]?.index ?? 0, quote: 'мне очень не хватает мотивации и поддержки от родителей', type: 'pain', summary: 'Выдуманная цитата' },
    ],
  };
}

function mockThemes(refs: { ref: string; type: string }[]) {
  return {
    themes: (['pain', 'need', 'behavior'] as const).map((type) => ({
      title: `Тема: ${TYPE_RU[type]}`,
      description: 'mock',
      observationIds: refs.filter((r) => r.type === type).map((r) => r.ref),
    })),
  };
}

async function pool<T>(items: T[], limit: number, fn: (item: T) => Promise<void>) {
  const queue = [...items];
  await Promise.all(Array.from({ length: Math.min(limit, queue.length) }, async () => {
    while (queue.length) await fn(queue.shift()!);
  }));
}

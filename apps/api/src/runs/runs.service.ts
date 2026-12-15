import { InjectQueue } from '@nestjs/bullmq';
import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import type { Queue } from 'bullmq';
import { timingSafeEqual } from 'node:crypto';
import type { Turn } from '../core/types.js';
import { countVerdict, stripRefs, unquotedMentions } from '../core/verdict.js';
import { env } from '../env.js';
import { createProvider } from '../llm/factory.js';
import { Pipeline, SIGNAL_BELOW } from '../pipeline/pipeline.js';
import { PrismaService } from '../prisma.service.js';
import { assertNotDemo, lockStudy } from '../studies/studies.service.js';
import { RUNS_QUEUE } from '../queue.js';

const JOB_OPTS = { attempts: 2, backoff: { type: 'exponential', delay: 10_000 }, removeOnComplete: 100, removeOnFail: 100 };

@Injectable()
export class RunsService {
  constructor(
    private readonly db: PrismaService,
    @InjectQueue(RUNS_QUEUE) private readonly queue: Queue,
  ) {}

  /** На публичном демо новые прогоны тратят кредиты — закрываем паролем из .env. */
  private checkPassword(password: string | undefined) {
    if (!env.RUN_PASSWORD) return;
    const a = Buffer.from(password ?? '');
    const b = Buffer.from(env.RUN_PASSWORD);
    if (a.length !== b.length || !timingSafeEqual(a, b))
      throw new ForbiddenException('Новый прогон на демо — по паролю. Готовые отчёты открыты без него.');
  }

  /** Pipeline нужен API только для создания шагов: сам LLM не вызывается, ключ не трогается. */
  private pipeline() {
    // mock отвечает заготовкой: в тестах это нужно, а в интерфейсе выглядит как настоящий отчёт.
    if (env.LLM_PROVIDER === 'mock' && !env.ALLOW_MOCK)
      throw new BadRequestException(
        'Модель не подключена: в .env стоит LLM_PROVIDER=mock. Укажите anthropic с ключом, ollama или openai-compatible — см. README, раздел «Запуск». Готовые отчёты открываются и без модели.',
      );
    let provider;
    try {
      provider = createProvider();
    } catch (e) {
      throw new BadRequestException(`LLM не настроена: ${(e as Error).message}`);
    }
    return new Pipeline(this.db, { provider } as never);
  }

  async start(studyId: string, password?: string) {
    this.checkPassword(password);
    const run = await this.db.$transaction(async (db) => {
      await lockStudy(db, studyId);
      if (!(await db.interview.count({ where: { studyId } })))
        throw new BadRequestException('Сначала загрузите хотя бы одну расшифровку');
      const active = await db.run.findFirst({ where: { studyId, status: { in: ['queued', 'running'] } } });
      if (active) throw new ConflictException({ message: 'Прогон уже идёт', runId: active.id });
      return this.pipeline().createRun(studyId, db);
    });
    await this.queue.add('run', { runId: run.id }, { ...JOB_OPTS, jobId: run.id });
    return run;
  }

  async resume(runId: string, password?: string) {
    this.checkPassword(password);
    const run = await this.db.run.findUnique({ where: { id: runId }, include: { study: { select: { isDemo: true } } } });
    if (!run) throw new NotFoundException('Прогон не найден');
    assertNotDemo(run.study);
    if (run.status !== 'partial' && run.status !== 'failed') throw new ConflictException('Продолжить можно только прогон с ошибками');
    await this.pipeline().resetFailed(runId);
    await this.queue.add('run', { runId }, { ...JOB_OPTS, jobId: `${runId}-${Date.now()}` });
    return { id: runId, status: 'queued' };
  }

  async setExcluded(runId: string, observationId: string, excluded: boolean) {
    const run = await this.db.run.findUnique({
      where: { id: runId },
      select: { status: true, study: { select: { isDemo: true } } },
    });
    if (!run) throw new NotFoundException('Прогон не найден');
    assertNotDemo(run.study);
    if (run.status !== 'done') throw new ConflictException('Изменять цитаты можно только в готовом отчёте');
    const changed = await this.db.observation.updateMany({
      where: { id: observationId, runId, quoteStatus: 'exact' },
      data: { excluded },
    });
    if (!changed.count) throw new NotFoundException('Дословная цитата не найдена в этом отчёте');
    return { id: observationId, excluded };
  }

  async get(runId: string) {
    const run = await this.db.run.findUnique({
      where: { id: runId },
      include: {
        steps: { orderBy: { order: 'asc' } },
        study: { select: { id: true, title: true, goal: true, isDemo: true } },
        themes: { orderBy: { order: 'asc' }, include: { observations: { select: { observationId: true } } } },
        hypotheses: { include: { hypothesis: true } },
      },
    });
    if (!run) throw new NotFoundException('Прогон не найден');

    // Состав и номера фиксируются при создании разбора. Позже в исследование могут добавить файлы.
    const interviewIds = run.steps.filter((s) => s.name.startsWith('extract:')).map((s) => s.name.slice('extract:'.length));
    const [observations, interviews, llm] = await Promise.all([
      this.db.observation.findMany({ where: { runId }, orderBy: [{ interviewId: 'asc' }, { turnIndex: 'asc' }] }),
      this.db.interview.findMany({ where: { studyId: run.studyId, id: { in: interviewIds } } }),
      this.db.llmCall.aggregate({
        where: { runId },
        _count: true,
        _sum: { inputTokens: true, outputTokens: true, costUsd: true, durationMs: true },
      }),
    ]);
    const failedCalls = await this.db.llmCall.count({ where: { runId, ok: false } });

    const interviewInfo = new Map(interviews.map((i) => [
      i.id,
      { id: i.id, n: interviewIds.indexOf(i.id) + 1, filename: i.filename, title: i.title, turns: i.turns as unknown as Turn[] },
    ]));
    const view = (o: (typeof observations)[number]) => {
      const i = interviewInfo.get(o.interviewId);
      const turn = o.turnIndex !== null ? i?.turns[o.turnIndex] : null;
      // Нормализация ищет по границам слов. Возвращаем кавычки и знаки конца фразы из источника.
      let { start, end } = o;
      if (turn && start !== null && end !== null) {
        while (start > 0 && /[«[(]/u.test(turn.text[start - 1]!)) start--;
        while (end < turn.text.length && /[»\]).!?…]/u.test(turn.text[end]!)) end++;
      }
      const source = turn && start !== null && end !== null ? turn.text.slice(start, end) : null;
      return {
        id: o.id,
        quote: source ?? o.quote,
        modelQuote: o.quoteStatus === 'fuzzy' ? o.quote : null,
        speaker: turn?.speaker ?? null,
        summary: o.summary,
        type: o.type,
        quoteStatus: o.quoteStatus,
        score: o.score,
        turnIndex: o.turnIndex,
        start,
        end,
        timecode: turn?.start ?? null,
        interview: i ? { id: i.id, n: i.n, filename: i.filename, title: i.title } : null,
      };
    };
    // В старых отчётах могли остаться ссылки на похожие фразы. Считаем только действующие аргументы.
    const exact = observations.filter((o) => o.quoteStatus === 'exact' && interviewInfo.has(o.interviewId));
    const evidence = exact.filter((o) => !o.excluded);
    const byId = new Map(evidence.map((o) => [o.id, o]));
    const resolve = (ids: string[]) => ids.map((id) => byId.get(id)).filter((o) => o !== undefined);
    const review = observations.filter((o) => o.quoteStatus === 'fuzzy').map(view);
    const rejected = observations.filter((o) => o.quoteStatus === 'not_found' || o.quoteStatus === 'interviewer').map(view);
    const inThemes = new Set(run.themes.flatMap((t) => t.observations.map((x) => x.observationId)));

    const stepView = run.steps.map((s) => {
      if (!s.name.startsWith('extract:')) return { ...s, interview: null };
      const id = s.name.slice('extract:'.length);
      // Некоторые источники могли удалить до появления блокировки. Их номера переиспользовать нельзя.
      const filename = interviewInfo.get(id)?.filename ?? 'Интервью удалено';
      return { ...s, interview: { n: interviewIds.indexOf(id) + 1, filename } };
    });

    return {
      id: run.id,
      status: run.status,
      provider: run.provider,
      model: run.model,
      error: run.error,
      createdAt: run.createdAt,
      finishedAt: run.finishedAt,
      study: run.study,
      steps: stepView,
      themes: run.themes
        .map(({ observations: links, ...t }) => {
          const obs = resolve(links.map((l) => l.observationId));
          const respondentCount = new Set(obs.map((o) => o.interviewId)).size;
          return { ...t, respondentCount, isSignal: respondentCount < SIGNAL_BELOW, observations: obs.map(view) };
        })
        .filter((t) => t.respondentCount > 0),
      hypotheses: run.hypotheses
        .sort((a, b) => a.hypothesis.code.localeCompare(b.hypothesis.code, 'en', { numeric: true }))
        .map((h) => {
          const support = resolve(h.supportIds);
          const refute = resolve(h.refuteIds);
          const ids = new Set([...h.supportIds, ...h.refuteIds]);
          const removed = exact.filter((o) => o.excluded && ids.has(o.id));
          const numbers = (rows: typeof exact) => rows.map((o) => interviewInfo.get(o.interviewId)!.n);
          return {
            code: h.hypothesis.code,
            text: h.hypothesis.text,
            verdict: h.verdict,
            rationale: stripRefs(h.rationale),
            count: countVerdict(h.verdict, support, refute, interviewIds.length),
            // Отделяем ручную правку от изначально неподкреплённого довода модели.
            excludedFrom: [...new Set(numbers(removed))].sort((a, b) => a - b),
            unquoted: unquotedMentions(h.rationale, numbers([...support, ...refute, ...removed])),
            support: support.map(view),
            refute: refute.map(view),
          };
        }),
      /** Проверенные цитаты, которые не вошли ни в одну тему. */
      unthemed: evidence.filter((o) => !inThemes.has(o.id)).map(view),
      review,
      excluded: exact.filter((o) => o.excluded).map(view),
      /** Цитаты, которые не нашлись в исходнике или принадлежат интервьюеру: в отчёт не идут, показываем для прозрачности. */
      rejected,
      stats: {
        observations: observations.length,
        exact: exact.length,
        fuzzy: review.length,
        rejected: rejected.length,
        llmCalls: llm._count,
        llmFailedCalls: failedCalls,
        inputTokens: llm._sum.inputTokens ?? 0,
        outputTokens: llm._sum.outputTokens ?? 0,
        costUsd: llm._sum.costUsd ?? 0,
        llmTimeMs: llm._sum.durationMs ?? 0,
      },
    };
  }
}

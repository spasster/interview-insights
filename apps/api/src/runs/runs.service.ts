import { InjectQueue } from '@nestjs/bullmq';
import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import type { Queue } from 'bullmq';
import { timingSafeEqual } from 'node:crypto';
import type { Turn } from '../core/types.js';
import { countVerdict, stripRefs, unquotedMentions } from '../core/verdict.js';
import { env } from '../env.js';
import { createProvider } from '../llm/factory.js';
import { Pipeline } from '../pipeline/pipeline.js';
import { PrismaService } from '../prisma.service.js';
import { assertNotDemo } from '../studies/studies.service.js';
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
    const study = await this.db.study.findUnique({ where: { id: studyId }, include: { _count: { select: { interviews: true } } } });
    if (!study) throw new NotFoundException('Исследование не найдено');
    assertNotDemo(study);
    if (study._count.interviews === 0) throw new BadRequestException('Сначала загрузите хотя бы одну расшифровку');
    const active = await this.db.run.findFirst({ where: { studyId, status: { in: ['queued', 'running'] } } });
    if (active) throw new ConflictException({ message: 'Прогон уже идёт', runId: active.id });

    const run = await this.pipeline().createRun(studyId);
    await this.queue.add('run', { runId: run.id }, { ...JOB_OPTS, jobId: run.id });
    return run;
  }

  async resume(runId: string, password?: string) {
    this.checkPassword(password);
    const run = await this.db.run.findUnique({ where: { id: runId } });
    if (!run) throw new NotFoundException('Прогон не найден');
    if (run.status !== 'partial' && run.status !== 'failed') throw new ConflictException('Продолжить можно только прогон с ошибками');
    await this.pipeline().resetFailed(runId);
    await this.queue.add('run', { runId }, { ...JOB_OPTS, jobId: `${runId}-${Date.now()}` });
    return { id: runId, status: 'queued' };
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

    const [observations, interviews, llm] = await Promise.all([
      this.db.observation.findMany({ where: { runId }, orderBy: [{ interviewId: 'asc' }, { turnIndex: 'asc' }] }),
      this.db.interview.findMany({ where: { studyId: run.studyId }, orderBy: { createdAt: 'asc' } }),
      this.db.llmCall.aggregate({
        where: { runId },
        _count: true,
        _sum: { inputTokens: true, outputTokens: true, costUsd: true, durationMs: true },
      }),
    ]);
    const failedCalls = await this.db.llmCall.count({ where: { runId, ok: false } });

    const interviewInfo = new Map(
      interviews.map((i, n) => [i.id, { id: i.id, n: n + 1, filename: i.filename, title: i.title, turns: i.turns as unknown as Turn[] }]),
    );
    const view = (o: (typeof observations)[number]) => {
      const i = interviewInfo.get(o.interviewId);
      return {
        id: o.id,
        quote: o.quote,
        summary: o.summary,
        type: o.type,
        quoteStatus: o.quoteStatus,
        score: o.score,
        turnIndex: o.turnIndex,
        start: o.start,
        end: o.end,
        timecode: o.turnIndex !== null ? (i?.turns[o.turnIndex]?.start ?? null) : null,
        interview: i ? { id: i.id, n: i.n, filename: i.filename, title: i.title } : null,
      };
    };
    const obsById = new Map(observations.map((o) => [o.id, view(o)]));
    const inThemes = new Set(run.themes.flatMap((t) => t.observations.map((x) => x.observationId)));

    const stepView = run.steps.map((s) => {
      const id = s.name.startsWith('extract:') ? s.name.slice(8) : null;
      return { ...s, interview: id ? (interviewInfo.get(id) ? { n: interviewInfo.get(id)!.n, filename: interviewInfo.get(id)!.filename } : null) : null };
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
      themes: run.themes.map(({ observations: links, ...t }) => ({
        ...t,
        observations: links.map((l) => obsById.get(l.observationId)!).filter(Boolean),
      })),
      hypotheses: run.hypotheses
        .sort((a, b) => a.hypothesis.code.localeCompare(b.hypothesis.code))
        .map((h) => {
          const support = h.supportIds.map((id) => observations.find((o) => o.id === id)).filter((o) => o !== undefined);
          const refute = h.refuteIds.map((id) => observations.find((o) => o.id === id)).filter((o) => o !== undefined);
          return {
            code: h.hypothesis.code,
            text: h.hypothesis.text,
            verdict: h.verdict,
            rationale: stripRefs(h.rationale),
            count: countVerdict(h.verdict, support, refute, interviews.length),
            /** Интервью из обоснования, у которых нет цитат по этой гипотезе. */
            unquoted: unquotedMentions(
              h.rationale,
              [...support, ...refute].map((o) => interviewInfo.get(o.interviewId)?.n ?? 0),
            ),
            support: support.map(view),
            refute: refute.map(view),
          };
        }),
      /** Проверенные цитаты, которые не вошли ни в одну тему. */
      unthemed: observations.filter((o) => ['exact', 'fuzzy'].includes(o.quoteStatus) && !inThemes.has(o.id)).map(view),
      /** Цитаты, которые не нашлись в исходнике или принадлежат интервьюеру: в отчёт не идут, показываем для прозрачности. */
      rejected: observations.filter((o) => o.quoteStatus === 'not_found' || o.quoteStatus === 'interviewer').map(view),
      stats: {
        observations: observations.length,
        exact: observations.filter((o) => o.quoteStatus === 'exact').length,
        fuzzy: observations.filter((o) => o.quoteStatus === 'fuzzy').length,
        rejected: observations.filter((o) => o.quoteStatus === 'not_found' || o.quoteStatus === 'interviewer').length,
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

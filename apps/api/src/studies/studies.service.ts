import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { createHash } from 'node:crypto';
import { prepareInterview, type PreparedInterview } from '../core/prepare.js';
import { InputError, type Turn } from '../core/types.js';
import { byCode } from '../core/verdict.js';
import type { Prisma } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma.service.js';
import type { CreateStudyDto } from './dto.js';

export const MAX_INTERVIEWS = 10;

export const DEMO_READONLY = 'Пример только для просмотра: создайте своё исследование и загрузите расшифровки.';

/** Демо видят все по ссылке: менять его нельзя, иначе следующий проверяющий откроет сломанный пример. */
export function assertNotDemo(study: { isDemo: boolean } | null) {
  if (study?.isDemo) throw new ForbiddenException(DEMO_READONLY);
}

/** Запуск разбора и изменения его источников не могут обогнать друг друга. */
export async function lockStudy(db: Prisma.TransactionClient, id: string) {
  const [study] = await db.$queryRaw<{ isDemo: boolean }[]>`SELECT "isDemo" FROM "Study" WHERE id = ${id} FOR UPDATE`;
  if (!study) throw new NotFoundException('Исследование не найдено');
  assertNotDemo(study);
}

// Сравниваем уже обезличенный диалог, даже если изменились файл, заголовок или таймкоды.
function fingerprint(turns: Turn[]) {
  const lines = turns.map((t) => [t.speaker, t.text.trim().replace(/\s+/gu, ' ')]);
  return createHash('sha256').update(JSON.stringify(lines)).digest('hex');
}

export interface UploadResult {
  filename: string;
  ok: boolean;
  error?: string;
  interviewId?: string;
}

@Injectable()
export class StudiesService {
  constructor(private readonly db: PrismaService) {}

  create(dto: CreateStudyDto) {
    return this.db.study.create({
      data: {
        title: dto.title,
        goal: dto.goal,
        hypotheses: { create: dto.hypotheses.map((text, i) => ({ code: `H${i + 1}`, text })) },
      },
      include: { hypotheses: true },
    });
  }

  async list(demoOnly = false) {
    const studies = await this.db.study.findMany({
      where: demoOnly ? { isDemo: true } : {},
      orderBy: { createdAt: 'desc' },
      include: {
        _count: { select: { interviews: true } },
        runs: { orderBy: { createdAt: 'desc' }, take: 1, select: { id: true, status: true, createdAt: true } },
      },
    });
    return studies.map(({ _count, runs, ...s }) => ({ ...s, interviewCount: _count.interviews, lastRun: runs[0] ?? null }));
  }

  async get(id: string) {
    const study = await this.db.study.findUnique({
      where: { id },
      include: {
        hypotheses: { orderBy: { code: 'asc' } },
        interviews: { orderBy: [{ createdAt: 'asc' }, { id: 'asc' }] },
        runs: { orderBy: { createdAt: 'desc' }, select: { id: true, status: true, createdAt: true, finishedAt: true } },
      },
    });
    if (!study) throw new NotFoundException('Исследование не найдено');
    study.hypotheses.sort(byCode);
    const steps = await this.db.runStep.findMany({
      where: { run: { studyId: id }, name: { startsWith: 'extract:' } },
      distinct: ['name'],
      select: { name: true },
    });
    const locked = new Set(steps.map((s) => s.name.slice('extract:'.length)));
    return {
      ...study,
      interviews: study.interviews.map(({ turns, ...i }) => ({
        ...i,
        locked: locked.has(i.id),
        ...summarizeTurns(turns as unknown as Turn[]),
      })),
    };
  }

  async remove(id: string) {
    assertNotDemo(await this.db.study.findUnique({ where: { id }, select: { isDemo: true } }));
    await this.db.study.delete({ where: { id } }).catch(() => {
      throw new NotFoundException('Исследование не найдено');
    });
  }

  /** Каждый файл обрабатывается отдельно: ошибка одного не мешает остальным. */
  async upload(studyId: string, files: Express.Multer.File[]): Promise<UploadResult[]> {
    if (!files?.length) throw new BadRequestException('Не выбрано ни одного файла');
    const study = await this.db.study.findUnique({ where: { id: studyId }, select: { id: true, isDemo: true } });
    if (!study) throw new NotFoundException('Исследование не найдено');
    assertNotDemo(study);

    // Парсим до транзакции, чтобы не держать блокировку во время разбора .docx.
    const prepared: ({ filename: string; interview: PreparedInterview } | { filename: string; error: string })[] = [];
    for (const file of files) {
      const filename = file.originalname;
      try {
        prepared.push({ filename, interview: await prepareInterview(filename, file.buffer) });
      } catch (e) {
        if (!(e instanceof InputError)) throw e;
        prepared.push({ filename, error: e.message });
      }
    }

    return this.db.$transaction(async (db) => {
      await lockStudy(db, studyId);
      const current = await db.interview.findMany({
        where: { studyId },
        orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
        select: { turns: true },
      });
      const seen = new Map(current.map((i, n) => [fingerprint(i.turns as unknown as Turn[]), n + 1]));
      let total = current.length;
      const results: UploadResult[] = [];
      for (const item of prepared) {
        const { filename } = item;
        if ('error' in item) {
          results.push({ filename, ok: false, error: item.error });
          continue;
        }
        const p = item.interview;
        const hash = fingerprint(p.turns);
        const duplicate = seen.get(hash);
        if (duplicate) {
          results.push({ filename, ok: false, error: `Эта расшифровка уже загружена как И${duplicate}` });
          continue;
        }
        if (total >= MAX_INTERVIEWS) {
          results.push({ filename, ok: false, error: `В исследовании уже ${MAX_INTERVIEWS} интервью — это максимум` });
          continue;
        }
        const created = await db.interview.create({
          data: {
            studyId,
            filename,
            format: p.format,
            title: p.title,
            turns: p.turns as object[],
            interviewer: p.interviewer,
            pii: p.pii,
          },
        });
        seen.set(hash, ++total);
        results.push({ filename, ok: true, interviewId: created.id });
      }
      return results;
    });
  }

  async getInterview(id: string) {
    const i = await this.db.interview.findUnique({ where: { id } });
    if (!i) throw new NotFoundException('Интервью не найдено');
    return i;
  }

  private async editableInterview(db: Prisma.TransactionClient, id: string) {
    const i = await db.interview.findUnique({ where: { id } });
    if (!i) throw new NotFoundException('Интервью не найдено');
    await lockStudy(db, i.studyId);
    if (await db.runStep.findFirst({ where: { name: `extract:${id}`, run: { studyId: i.studyId } }, select: { id: true } }))
      throw new ConflictException('Интервью уже использовано в разборе. Изменить его нельзя, чтобы сохранить отчёт.');
    return i;
  }

  async setInterviewer(id: string, interviewer: string) {
    return this.db.$transaction(async (db) => {
      const i = await this.editableInterview(db, id);
      const speakers = new Set((i.turns as unknown as Turn[]).map((t) => t.speaker));
      if (!speakers.has(interviewer)) throw new BadRequestException(`В интервью нет спикера «${interviewer}»`);
      return db.interview.update({ where: { id }, data: { interviewer }, select: { id: true, interviewer: true } });
    });
  }

  async removeInterview(id: string) {
    await this.db.$transaction(async (db) => {
      await this.editableInterview(db, id);
      await db.interview.delete({ where: { id } });
    });
  }
}

function summarizeTurns(turns: Turn[]) {
  const speakers = [...new Set(turns.map((t) => t.speaker))];
  const last = turns.at(-1)?.start ?? null;
  // Первая длинная реплика каждого спикера: по ней человек в UI узнаёт, кто интервьюер.
  const samples = Object.fromEntries(
    speakers.map((sp) => {
      const t = turns.find((x) => x.speaker === sp && x.text.length > 40) ?? turns.find((x) => x.speaker === sp)!;
      return [sp, t.text.length > 160 ? `${t.text.slice(0, 160)}…` : t.text];
    }),
  );
  return { turnCount: turns.length, speakers, samples, durationSec: last };
}

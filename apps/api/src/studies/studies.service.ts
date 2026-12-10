import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { prepareInterview } from '../core/prepare.js';
import { InputError, type Turn } from '../core/types.js';
import { PrismaService } from '../prisma.service.js';
import type { CreateStudyDto } from './dto.js';

export const MAX_INTERVIEWS = 10;

export const DEMO_READONLY = 'Пример только для просмотра: создайте своё исследование и загрузите расшифровки.';

/** Демо видят все по ссылке: менять его нельзя, иначе следующий проверяющий откроет сломанный пример. */
export function assertNotDemo(study: { isDemo: boolean } | null) {
  if (study?.isDemo) throw new ForbiddenException(DEMO_READONLY);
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

  async list() {
    const studies = await this.db.study.findMany({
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
        interviews: { orderBy: { createdAt: 'asc' } },
        runs: { orderBy: { createdAt: 'desc' }, select: { id: true, status: true, createdAt: true, finishedAt: true } },
      },
    });
    if (!study) throw new NotFoundException('Исследование не найдено');
    return {
      ...study,
      interviews: study.interviews.map(({ turns, ...i }) => ({ ...i, ...summarizeTurns(turns as unknown as Turn[]) })),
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
    const existing = await this.db.interview.count({ where: { studyId } });
    const study = await this.db.study.findUnique({ where: { id: studyId }, select: { id: true, isDemo: true } });
    if (!study) throw new NotFoundException('Исследование не найдено');
    assertNotDemo(study);

    const results: UploadResult[] = [];
    let slots = MAX_INTERVIEWS - existing;
    for (const file of files) {
      const filename = file.originalname;
      if (slots <= 0) {
        results.push({ filename, ok: false, error: `В исследовании уже ${MAX_INTERVIEWS} интервью — это максимум` });
        continue;
      }
      try {
        const p = await prepareInterview(filename, file.buffer);
        const created = await this.db.interview.create({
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
        slots--;
        results.push({ filename, ok: true, interviewId: created.id });
      } catch (e) {
        if (!(e instanceof InputError)) throw e;
        results.push({ filename, ok: false, error: e.message });
      }
    }
    return results;
  }

  async getInterview(id: string) {
    const i = await this.db.interview.findUnique({ where: { id } });
    if (!i) throw new NotFoundException('Интервью не найдено');
    return i;
  }

  private async interviewOfEditableStudy(id: string) {
    const i = await this.db.interview.findUnique({ where: { id }, include: { study: { select: { isDemo: true } } } });
    if (!i) throw new NotFoundException('Интервью не найдено');
    assertNotDemo(i.study);
    return i;
  }

  async setInterviewer(id: string, interviewer: string) {
    const i = await this.interviewOfEditableStudy(id);
    const speakers = new Set((i.turns as unknown as Turn[]).map((t) => t.speaker));
    if (!speakers.has(interviewer)) throw new BadRequestException(`В интервью нет спикера «${interviewer}»`);
    return this.db.interview.update({ where: { id }, data: { interviewer }, select: { id: true, interviewer: true } });
  }

  async removeInterview(id: string) {
    await this.interviewOfEditableStudy(id);
    await this.db.interview.delete({ where: { id } }).catch(() => {
      throw new NotFoundException('Интервью не найдено');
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

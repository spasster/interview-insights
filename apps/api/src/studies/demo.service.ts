import { Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../prisma.service.js';

@Injectable()
export class DemoService {
  constructor(private readonly db: PrismaService) {}

  /** Новый бриф и уже замаскированные интервью. Исходный отчёт и его история остаются в примере. */
  async copy(studyId: string) {
    const source = await this.db.study.findFirst({
      where: { id: studyId, isDemo: true },
      include: { hypotheses: true, interviews: { orderBy: { createdAt: 'asc' } } },
    });
    if (!source) throw new NotFoundException('Пример не найден');
    const now = Date.now();
    return this.db.study.create({
      data: {
        title: source.title + ' (копия)',
        goal: source.goal,
        hypotheses: { create: source.hypotheses.map(({ code, text }) => ({ code, text })) },
        interviews: {
          create: source.interviews.map(({ filename, format, title, turns, interviewer, pii }, index) => ({
            filename, format, title, turns: turns as object[], interviewer, pii: pii as object,
            // PostgreSQL проставляет одинаковый now() для всей транзакции.
            createdAt: new Date(now + index),
          })),
        },
      },
      select: { id: true },
    });
  }
}

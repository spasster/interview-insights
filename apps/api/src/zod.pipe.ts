import { BadRequestException, type PipeTransform } from '@nestjs/common';
import type { z } from 'zod';

export class ZodPipe<T extends z.ZodType> implements PipeTransform {
  constructor(private readonly schema: T) {}

  transform(value: unknown): z.infer<T> {
    const r = this.schema.safeParse(value);
    if (!r.success) {
      const issues = r.error.issues.map((i) => ({ path: i.path.join('.'), message: i.message }));
      // В message — сами причины: интерфейс показывает только его
      throw new BadRequestException({ message: `Неверные данные: ${issues.map((i) => i.message).join('; ')}`, issues });
    }
    return r.data;
  }
}

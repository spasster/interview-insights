import { type CanActivate, type ExecutionContext, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { Request } from 'express';
import { env } from './env.js';
import { PrismaService } from './prisma.service.js';

/** На публичном стенде любой новый маршрут закрыт, пока его явно не разрешили. */
export const DemoRead = Reflector.createDecorator<'public' | 'study' | 'interviews' | 'runs'>();

@Injectable()
export class DemoGuard implements CanActivate {
  constructor(private readonly reflector: Reflector, private readonly db: PrismaService) {}

  async canActivate(ctx: ExecutionContext) {
    if (!env.DEMO_ONLY) return true;
    const req = ctx.switchToHttp().getRequest<Request<{ id: string }>>();
    const scope = this.reflector.get(DemoRead, ctx.getHandler());
    if (!scope || (req.method !== 'GET' && req.method !== 'HEAD'))
      throw new ForbiddenException('На этом стенде доступен только просмотр примера.');
    if (scope === 'public') return true;

    const { id } = req.params;
    const demo = await this.db.study.findFirst({
      where: { isDemo: true, ...(scope === 'study' ? { id } : { [scope]: { some: { id } } }) },
      select: { id: true },
    });
    if (!demo) throw new NotFoundException('Страница не найдена');
    return true;
  }
}

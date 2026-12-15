import { type ExecutionContext, ForbiddenException, NotFoundException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { CapabilitiesController } from './capabilities.controller.js';
import { DemoGuard } from './demo.guard.js';
import { env } from './env.js';
import type { PrismaService } from './prisma.service.js';
import { RunsController } from './runs/runs.controller.js';
import { StudiesController } from './studies/studies.controller.js';
import { StudiesService } from './studies/studies.service.js';

vi.mock('./env.js', () => ({ env: { REDIS_URL: 'redis://127.0.0.1:6379' } }));

beforeEach(() => {
  Object.assign(env, {
    DEMO_ONLY: false, LLM_PROVIDER: 'mock', ALLOW_MOCK: false, RUN_PASSWORD: '',
    ANTHROPIC_API_KEY: '', LLM_BASE_URL: '', LLM_MODEL: '',
  });
});

describe('GET /capabilities', () => {
  it.each([
    [{ DEMO_ONLY: true, RUN_PASSWORD: 'test' }, 'demo'],
    [{ RUN_PASSWORD: 'test' }, 'unconfigured'],
    [{ ALLOW_MOCK: true }, 'ready'],
    [{ LLM_PROVIDER: 'anthropic' }, 'unconfigured'],
    [{ LLM_PROVIDER: 'openai-compatible', LLM_MODEL: 'test' }, 'unconfigured'],
    [{ LLM_PROVIDER: 'openai-compatible', LLM_MODEL: 'test', LLM_BASE_URL: 'http://localhost:1234/v1' }, 'ready'],
    [{ LLM_PROVIDER: 'ollama', RUN_PASSWORD: 'test' }, 'password'],
    [{ LLM_PROVIDER: 'claude-cli' }, 'ready'],
  ] as const)('настройки %o → %s', (config, runMode) => {
    Object.assign(env, config);
    expect(new CapabilitiesController().get()).toEqual({ demoOnly: env.DEMO_ONLY, runMode });
  });
});

describe('публичное демо', () => {
  const studies = StudiesController.prototype;
  const runs = RunsController.prototype;
  const findFirst = vi.fn();
  const findMany = vi.fn().mockResolvedValue([]);
  const db = { study: { findFirst, findMany } } as unknown as PrismaService;
  const guard = new DemoGuard(new Reflector(), db);
  const check = (handler: Function, method = 'GET') => guard.canActivate({
    getHandler: () => handler,
    switchToHttp: () => ({ getRequest: () => ({ method, params: { id: 'target' } }) }),
  } as ExecutionContext);

  beforeEach(() => {
    env.DEMO_ONLY = true;
    vi.clearAllMocks();
  });

  it('показывает настройки и отбирает только примеры в запросе списка', async () => {
    await expect(check(CapabilitiesController.prototype.get)).resolves.toBe(true);
    await expect(check(studies.list)).resolves.toBe(true);
    await new StudiesController(new StudiesService(db), {} as never).list();
    expect(findMany).toHaveBeenCalledWith(expect.objectContaining({ where: { isDemo: true } }));
  });

  it.each([
    [studies.get, { id: 'target' }],
    [studies.getInterview, { interviews: { some: { id: 'target' } } }],
    [runs.get, { runs: { some: { id: 'target' } } }],
  ] as const)('проверяет связь объекта с демо до чтения %o', async (handler, where) => {
    findFirst.mockResolvedValueOnce(null).mockResolvedValueOnce({ id: 'demo' });
    await expect(check(handler)).rejects.toThrow(NotFoundException);
    expect(findFirst).toHaveBeenCalledWith(expect.objectContaining({ where: { isDemo: true, ...where } }));
    await expect(check(handler)).resolves.toBe(true);
  });

  it('не разрешает запись и новые маршруты без явного допуска', async () => {
    await expect(check(() => {})).rejects.toThrow(ForbiddenException);
    for (const method of ['POST', 'PATCH', 'DELETE']) {
      await expect(check(studies.list, method)).rejects.toThrow(ForbiddenException);
    }
    expect(findFirst).not.toHaveBeenCalled();
  });

  it('в обычном режиме не меняет поведение контроллеров', async () => {
    env.DEMO_ONLY = false;
    await expect(check(studies.create, 'POST')).resolves.toBe(true);
    await expect(check(runs.review, 'PATCH')).resolves.toBe(true);
    await expect(check(studies.getInterview)).resolves.toBe(true);
    expect(findFirst).not.toHaveBeenCalled();
  });
});

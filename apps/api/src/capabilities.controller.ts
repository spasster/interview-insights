import { Controller, Get } from '@nestjs/common';
import { DemoRead } from './demo.guard.js';
import { env } from './env.js';
import { createProvider } from './llm/factory.js';

function runMode(): 'demo' | 'unconfigured' | 'password' | 'ready' {
  if (env.DEMO_ONLY) return 'demo';
  if (env.LLM_PROVIDER === 'mock' && !env.ALLOW_MOCK) return 'unconfigured';
  try {
    // Проверяем настройки тем же конструктором, что и при запуске. Запрос к модели не уходит.
    createProvider();
  } catch {
    return 'unconfigured';
  }
  return env.RUN_PASSWORD ? 'password' : 'ready';
}

@Controller()
export class CapabilitiesController {
  private readonly mode = runMode();

  @Get('capabilities')
  @DemoRead('public')
  get() {
    return { demoOnly: env.DEMO_ONLY, runMode: this.mode };
  }
}

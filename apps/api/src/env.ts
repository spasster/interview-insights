import { config } from 'dotenv';
import { z } from 'zod';

config({ path: ['.env', '../../.env'], quiet: true });

const schema = z.object({
  DATABASE_URL: z.string().min(1),
  REDIS_URL: z.string().default('redis://localhost:6379'),
  PORT: z.coerce.number().default(3001),
  LLM_PROVIDER: z.enum(['anthropic', 'claude-cli', 'ollama', 'openai-compatible', 'mock']).default('mock'),
  LLM_MODEL: z.string().default(''),
  LLM_EFFORT: z.enum(['low', 'medium', 'high']).default('medium'),
  ANTHROPIC_API_KEY: z.string().default(''),
  LLM_BASE_URL: z.string().default(''),
  LLM_API_KEY: z.string().default(''),
  RUN_PASSWORD: z.string().default(''),
  DEMO_ONLY: z.stringbool().default(false),
  /** Разрешить прогоны на заглушке mock (тесты, CI). */
  ALLOW_MOCK: z.stringbool().default(false),
});

export const env = schema.parse(process.env);

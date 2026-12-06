import type { PrismaClient } from '../generated/prisma/client.js';
import { env } from '../env.js';
import { AnthropicProvider } from './anthropic.provider.js';
import { ClaudeCliProvider } from './claude-cli.provider.js';
import { LlmClient, type LlmStore } from './llm.client.js';
import { MockProvider } from './mock.provider.js';
import { OpenAiCompatibleProvider } from './openai-compatible.provider.js';
import type { LlmProvider } from './types.js';

export function createProvider(): LlmProvider {
  switch (env.LLM_PROVIDER) {
    case 'anthropic':
      return new AnthropicProvider(env.ANTHROPIC_API_KEY, env.LLM_MODEL || 'claude-opus-5-5', env.LLM_EFFORT);
    case 'claude-cli':
      return new ClaudeCliProvider(env.LLM_MODEL || 'sonnet');
    case 'ollama':
      return new OpenAiCompatibleProvider('ollama', env.LLM_BASE_URL || 'http://localhost:11434/v1', env.LLM_MODEL || 'qwen3.5:9b', '', true);
    case 'openai-compatible':
      return new OpenAiCompatibleProvider('openai-compatible', env.LLM_BASE_URL, env.LLM_MODEL, env.LLM_API_KEY);
    case 'mock':
      return new MockProvider();
  }
}

/** Учёт каждого вызова в таблице LlmCall; успешный ответ с тем же хешем входа — кеш. */
export function prismaLlmStore(db: PrismaClient): LlmStore {
  return {
    async findCached(inputHash) {
      const hit = await db.llmCall.findFirst({ where: { inputHash, ok: true }, orderBy: { createdAt: 'desc' }, select: { response: true } });
      return hit?.response ?? null;
    },
    async record(call) {
      await db.llmCall.create({ data: { ...call, response: call.response as object | undefined } });
    },
  };
}

export function createLlmClient(db: PrismaClient): LlmClient {
  return new LlmClient(createProvider(), prismaLlmStore(db));
}

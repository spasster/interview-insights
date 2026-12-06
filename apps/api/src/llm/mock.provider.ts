import { RetryableLlmError, type LlmProvider, type ProviderRequest, type ProviderResponse } from './types.js';

export type MockFailure = 'rate_limit' | 'garbage';

/**
 * Для тестов и запуска без LLM. Можно заставить падать: первые N вызовов — 429 или мусор,
 * чтобы проверить, что пайплайн это переживает.
 */
export class MockProvider implements LlmProvider {
  readonly name = 'mock';
  readonly model = 'mock';
  calls = 0;

  constructor(private readonly failures: MockFailure[] = []) {}

  async complete(req: ProviderRequest): Promise<ProviderResponse> {
    const failure = this.failures[this.calls++];
    if (failure === 'rate_limit') throw new RetryableLlmError('mock: 429', 10);
    if (failure === 'garbage') return { data: { nonsense: true }, inputTokens: 10, outputTokens: 5, costUsd: 0 };
    return { data: req.mock(), inputTokens: Math.round(req.prompt.length / 3), outputTokens: 100, costUsd: 0 };
  }
}

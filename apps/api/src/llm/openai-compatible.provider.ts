import { FatalLlmError, RetryableLlmError, type LlmProvider, type ProviderRequest, type ProviderResponse } from './types.js';

/**
 * Любой OpenAI-совместимый /chat/completions: Ollama, LM Studio, OpenRouter.
 * Путь для проверяющих без ключа: Qwen локально.
 */
export class OpenAiCompatibleProvider implements LlmProvider {
  readonly name: string;

  constructor(
    name: string,
    private readonly baseUrl: string,
    readonly model: string,
    private readonly apiKey: string,
    /** Ollama: выключить рассуждения. Qwen 3.5 по умолчанию «думает» и тратит на это весь лимит токенов до JSON. */
    private readonly noThinking = false,
  ) {
    this.name = name;
    if (!baseUrl) throw new FatalLlmError(`LLM_PROVIDER=${name}, но LLM_BASE_URL пустой`);
    if (!model) throw new FatalLlmError(`LLM_PROVIDER=${name}, но LLM_MODEL пустой`);
  }

  async complete(req: ProviderRequest, signal: AbortSignal): Promise<ProviderResponse> {
    let res: Response;
    try {
      res = await fetch(`${this.baseUrl.replace(/\/$/, '')}/chat/completions`, {
        method: 'POST',
        signal,
        headers: { 'content-type': 'application/json', ...(this.apiKey ? { authorization: `Bearer ${this.apiKey}` } : {}) },
        body: JSON.stringify({
          model: this.model,
          max_tokens: req.maxTokens,
          temperature: 0,
          ...(this.noThinking ? { reasoning_effort: 'none' } : {}),
          messages: [
            { role: 'system', content: req.system },
            { role: 'user', content: req.prompt },
          ],
          response_format: { type: 'json_schema', json_schema: { name: 'result', strict: true, schema: req.jsonSchema } },
        }),
      });
    } catch (e) {
      throw new RetryableLlmError(`${this.name} недоступен: ${(e as Error).message}`);
    }
    if (res.status === 429 || res.status >= 500) {
      const ra = Number(res.headers.get('retry-after'));
      throw new RetryableLlmError(`${this.name}: HTTP ${res.status}`, Number.isFinite(ra) && ra > 0 ? ra * 1000 : undefined);
    }
    if (!res.ok) throw new FatalLlmError(`${this.name}: HTTP ${res.status} ${(await res.text()).slice(0, 300)}`);

    const body = (await res.json()) as {
      choices?: { message?: { content?: string }; finish_reason?: string }[];
      usage?: { prompt_tokens?: number; completion_tokens?: number };
    };
    const choice = body.choices?.[0];
    if (choice?.finish_reason === 'length') throw new RetryableLlmError('Ответ обрезан по лимиту токенов');
    let data: unknown;
    try {
      data = JSON.parse(choice?.message?.content ?? '');
    } catch {
      throw new RetryableLlmError('Модель вернула невалидный JSON');
    }
    return { data, inputTokens: body.usage?.prompt_tokens, outputTokens: body.usage?.completion_tokens, costUsd: 0 };
  }
}

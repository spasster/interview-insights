import Anthropic from '@anthropic-ai/sdk';
import { betaZodOutputFormat } from '@anthropic-ai/sdk/helpers/beta/zod';
import { FatalLlmError, RetryableLlmError, type LlmProvider, type ProviderRequest, type ProviderResponse } from './types.js';

/** $ за 1M токенов (вход, выход) — для учёта стоимости в отчёте. */
const PRICES: Record<string, [number, number]> = {
  'claude-opus-5-5': [4, 20],
  'claude-sonnet-5-5': [2, 10],
  'claude-haiku-5-5': [0.1, 0.5],
};

export class AnthropicProvider implements LlmProvider {
  readonly name = 'anthropic';
  private readonly client: Anthropic;

  constructor(
    apiKey: string,
    readonly model: string,
    private readonly effort: 'low' | 'medium' | 'high',
  ) {
    if (!apiKey) throw new FatalLlmError('LLM_PROVIDER=anthropic, но ANTHROPIC_API_KEY пустой');
    // Повторы делает наш пайплайн (с учётом и записью каждой попытки), не SDK.
    this.client = new Anthropic({ apiKey, maxRetries: 0, timeout: 180_000 });
  }

  async complete(req: ProviderRequest, signal: AbortSignal): Promise<ProviderResponse> {
    // Haiku не поддерживает серверный fallback при отказе модели
    const fallback = this.model.includes('haiku') ? {} : { betas: ['server-side-fallback-2026-07-01'], fallbacks: 'default' as const };
    try {
      const res = await this.client.beta.messages.parse(
        {
          model: this.model,
          max_tokens: req.maxTokens,
          system: req.system,
          messages: [{ role: 'user', content: req.prompt }],
          output_config: { format: betaZodOutputFormat(req.schema), effort: this.effort },
          ...fallback,
        },
        { signal },
      );
      if (res.stop_reason === 'refusal') throw new FatalLlmError('Модель отказалась отвечать на этот фрагмент');
      if (res.stop_reason === 'max_tokens') throw new RetryableLlmError('Ответ обрезан по лимиту токенов');
      const [inP, outP] = PRICES[this.model] ?? [0, 0];
      const input = res.usage.input_tokens + (res.usage.cache_read_input_tokens ?? 0) + (res.usage.cache_creation_input_tokens ?? 0);
      return {
        data: res.parsed_output,
        inputTokens: input,
        outputTokens: res.usage.output_tokens,
        costUsd: (input * inP + res.usage.output_tokens * outP) / 1e6,
      };
    } catch (e) {
      if (e instanceof RetryableLlmError || e instanceof FatalLlmError) throw e;
      if (e instanceof Anthropic.RateLimitError) {
        const ra = Number(e.headers?.get('retry-after'));
        throw new RetryableLlmError('Лимит запросов Anthropic (429)', Number.isFinite(ra) && ra > 0 ? ra * 1000 : undefined);
      }
      if (e instanceof Anthropic.AuthenticationError) throw new FatalLlmError('Неверный ANTHROPIC_API_KEY');
      if (e instanceof Anthropic.PermissionDeniedError) throw new FatalLlmError('Нет доступа к модели или региону (403)');
      if (e instanceof Anthropic.BadRequestError || e instanceof Anthropic.NotFoundError)
        throw new FatalLlmError(`Запрос отклонён: ${e.message}`);
      if (e instanceof Anthropic.APIConnectionTimeoutError) throw new RetryableLlmError('Таймаут ответа Anthropic');
      if (e instanceof Anthropic.APIError) throw new RetryableLlmError(`Ошибка Anthropic ${e.status ?? ''}: ${e.message}`);
      // Ошибка разбора JSON из SDK — модель вернула невалидный ответ, пробуем ещё раз
      throw new RetryableLlmError(`Не удалось разобрать ответ: ${(e as Error).message}`);
    }
  }
}

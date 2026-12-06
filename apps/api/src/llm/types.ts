import type { z } from 'zod';

export interface ProviderRequest {
  system: string;
  prompt: string;
  schema: z.ZodType;
  /** JSON Schema из zod — для провайдеров, которые принимают схему как JSON. */
  jsonSchema: Record<string, unknown>;
  maxTokens: number;
  /** Ответ для провайдера mock: каждый шаг сам знает, как выглядит правдоподобный ответ. */
  mock: () => unknown;
}

export interface ProviderResponse {
  /** Сырой объект; проверяется zod-схемой в LlmService, а не в провайдере. */
  data: unknown;
  inputTokens?: number;
  outputTokens?: number;
  costUsd?: number;
}

export interface LlmProvider {
  readonly name: string;
  readonly model: string;
  complete(req: ProviderRequest, signal: AbortSignal): Promise<ProviderResponse>;
}

/**
 * Сбой, который имеет смысл повторить: 429, 5xx, таймаут, обрезанный или кривой JSON.
 * retryAfterMs — если провайдер сказал, сколько ждать.
 */
export class RetryableLlmError extends Error {
  constructor(
    message: string,
    readonly retryAfterMs?: number,
  ) {
    super(message);
  }
}

/** Повтор не поможет: нет ключа, неверный запрос, модель не существует. */
export class FatalLlmError extends Error {}

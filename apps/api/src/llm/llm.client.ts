import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { z } from 'zod';
import { FatalLlmError, RetryableLlmError, type LlmProvider } from './types.js';

const PROMPTS_DIR = join(import.meta.dirname, '../../prompts');

/** Промпт из `prompts/<name>.md`: часть до `---user---` — system, после — шаблон запроса с {{переменными}}. */
export function loadPrompt(name: string, vars: Record<string, string>): { system: string; prompt: string } {
  const raw = readFileSync(join(PROMPTS_DIR, `${name}.md`), 'utf8');
  const [system, user] = raw.split(/^---user---$/m);
  if (!user) throw new Error(`В prompts/${name}.md нет разделителя ---user---`);
  const prompt = user.replace(/\{\{(\w+)\}\}/g, (_, k: string) => {
    if (!(k in vars)) throw new Error(`prompts/${name}.md: нет значения для {{${k}}}`);
    return vars[k]!;
  });
  return { system: system!.trim(), prompt: prompt.trim() };
}

export interface LlmCallLog {
  runId: string | null;
  step: string;
  provider: string;
  model: string;
  inputHash: string;
  ok: boolean;
  error?: string;
  inputTokens?: number;
  outputTokens?: number;
  costUsd?: number;
  durationMs: number;
  response?: unknown;
}

/** Где хранить учёт вызовов и кеш: в проде Postgres, в тестах — массив. */
export interface LlmStore {
  findCached(inputHash: string): Promise<unknown | null>;
  record(call: LlmCallLog): Promise<void>;
}

export interface GenerateRequest<T extends z.ZodType> {
  runId: string | null;
  step: string;
  system: string;
  prompt: string;
  schema: T;
  maxTokens?: number;
  mock: () => z.infer<T>;
}

export interface LlmClientOptions {
  timeoutMs?: number;
  /** Сколько раз повторять после первой попытки. */
  retries?: number;
  backoffMs?: (attempt: number, err: RetryableLlmError) => number;
  sleep?: (ms: number) => Promise<void>;
}

export class LlmClient {
  private readonly timeoutMs: number;
  private readonly retries: number;
  private readonly backoffMs: (attempt: number, err: RetryableLlmError) => number;
  private readonly sleep: (ms: number) => Promise<void>;

  constructor(
    readonly provider: LlmProvider,
    private readonly store: LlmStore,
    opts: LlmClientOptions = {},
  ) {
    this.timeoutMs = opts.timeoutMs ?? 240_000;
    this.retries = opts.retries ?? 3;
    // 429 с retry-after — ждём сколько сказали; иначе 3 с, 12 с, 48 с
    this.backoffMs = opts.backoffMs ?? ((a, e) => e.retryAfterMs ?? 3000 * 4 ** a);
    this.sleep = opts.sleep ?? ((ms) => new Promise((r) => setTimeout(r, ms)));
  }

  async generate<T extends z.ZodType>(req: GenerateRequest<T>): Promise<z.infer<T>> {
    const { $schema: _, ...jsonSchema } = z.toJSONSchema(req.schema) as Record<string, unknown>;
    const inputHash = createHash('sha256')
      .update(JSON.stringify([this.provider.name, this.provider.model, req.system, req.prompt, jsonSchema]))
      .digest('hex');

    // Тот же вход — тот же ответ: повтор прогона не платит дважды и не меняет результат.
    const cached = await this.store.findCached(inputHash);
    if (cached !== null) {
      const parsed = req.schema.safeParse(cached);
      if (parsed.success) return parsed.data;
    }

    const base = { runId: req.runId, step: req.step, provider: this.provider.name, model: this.provider.model, inputHash };
    let lastError: Error = new Error('LLM не вызывалась');
    for (let attempt = 0; attempt <= this.retries; attempt++) {
      const started = Date.now();
      const signal = AbortSignal.timeout(this.timeoutMs);
      try {
        const res = await this.provider.complete(
          { system: req.system, prompt: req.prompt, schema: req.schema, jsonSchema, maxTokens: req.maxTokens ?? 16_000, mock: req.mock },
          signal,
        );
        const parsed = req.schema.safeParse(res.data);
        const usage = { inputTokens: res.inputTokens, outputTokens: res.outputTokens, costUsd: res.costUsd };
        if (!parsed.success) {
          await this.store.record({ ...base, ...usage, ok: false, error: 'Ответ не прошёл схему', durationMs: Date.now() - started });
          // Текст zod английский и без места ошибки: человеку в списке шагов полезнее поле
          throw new RetryableLlmError(`Ответ не прошёл схему: поле ${parsed.error.issues[0]?.path.join('.') || 'верхнего уровня'}`);
        }
        await this.store.record({ ...base, ...usage, ok: true, durationMs: Date.now() - started, response: parsed.data });
        return parsed.data;
      } catch (e) {
        const err = e instanceof RetryableLlmError || e instanceof FatalLlmError ? e : new RetryableLlmError((e as Error).message);
        if (!(e instanceof RetryableLlmError && e.message.startsWith('Ответ не прошёл схему'))) {
          await this.store.record({ ...base, ok: false, error: err.message, durationMs: Date.now() - started });
        }
        lastError = err;
        if (err instanceof FatalLlmError || attempt === this.retries) break;
        await this.sleep(this.backoffMs(attempt, err as RetryableLlmError));
      }
    }
    throw lastError;
  }
}

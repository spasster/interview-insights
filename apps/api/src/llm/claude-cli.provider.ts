import { spawn } from 'node:child_process';
import { tmpdir } from 'node:os';
import { FatalLlmError, RetryableLlmError, type LlmProvider, type ProviderRequest, type ProviderResponse } from './types.js';

/**
 * Подписка владельца через `claude -p --json-schema`. Только для разработки и записи видео
 * на своей машине: worker в этом режиме запускается на хосте, не в Docker.
 */
export class ClaudeCliProvider implements LlmProvider {
  readonly name = 'claude-cli';

  constructor(readonly model: string) {}

  complete(req: ProviderRequest, signal: AbortSignal): Promise<ProviderResponse> {
    const args = [
      '-p',
      '--model', this.model,
      '--output-format', 'json',
      '--json-schema', JSON.stringify(req.jsonSchema),
      '--system-prompt', req.system,
      '--tools', '',
      '--setting-sources', '',
      '--strict-mcp-config',
      '--disable-slash-commands',
      '--no-session-persistence',
    ];
    return new Promise((resolve, reject) => {
      // cwd вне проекта, чтобы CLI не подхватил CLAUDE.md репозитория
      const child = spawn('claude', args, { cwd: tmpdir(), signal, stdio: ['pipe', 'pipe', 'pipe'] });
      let out = '';
      let err = '';
      child.stdout.on('data', (d) => (out += d));
      child.stderr.on('data', (d) => (err += d));
      child.on('error', (e) =>
        reject(e.name === 'AbortError' ? new RetryableLlmError('Таймаут claude -p') : new FatalLlmError(`Не запускается claude: ${e.message}`)),
      );
      child.on('close', (code) => {
        let parsed: {
          is_error?: boolean;
          result?: string;
          structured_output?: unknown;
          usage?: { input_tokens?: number; output_tokens?: number; cache_read_input_tokens?: number; cache_creation_input_tokens?: number };
          total_cost_usd?: number;
        };
        try {
          parsed = JSON.parse(out);
        } catch {
          return reject(new RetryableLlmError(`claude -p завершился с кодом ${code}: ${(err || out).slice(0, 300)}`));
        }
        if (parsed.is_error || parsed.structured_output === undefined) {
          const msg = String(parsed.result ?? err).slice(0, 300);
          return reject(/limit|overloaded|rate/i.test(msg) ? new RetryableLlmError(msg) : new RetryableLlmError(`claude -p: ${msg}`));
        }
        const u = parsed.usage ?? {};
        resolve({
          data: parsed.structured_output,
          inputTokens: (u.input_tokens ?? 0) + (u.cache_read_input_tokens ?? 0) + (u.cache_creation_input_tokens ?? 0),
          outputTokens: u.output_tokens,
          costUsd: parsed.total_cost_usd,
        });
      });
      child.stdin.end(req.prompt);
    });
  }
}

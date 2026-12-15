// Типы ответов API (apps/api/src/studies, apps/api/src/runs) и обёртка над $fetch.

export type RunStatus = 'queued' | 'running' | 'done' | 'partial' | 'failed';
export type StepStatus = 'pending' | 'running' | 'done' | 'failed' | 'skipped';
export type ObsType = 'pain' | 'need' | 'behavior';
export type QuoteStatus = 'exact' | 'fuzzy' | 'interviewer' | 'not_found';
export type Verdict = 'supported' | 'refuted' | 'mixed' | 'no_data';

export interface RunShort { id: string; status: RunStatus; createdAt: string; finishedAt?: string | null }

export interface StudyListItem {
  id: string; title: string; goal: string | null; isDemo: boolean; createdAt: string;
  interviewCount: number; lastRun: RunShort | null;
}

export interface InterviewSummary {
  id: string; filename: string; format: string; title: string | null; interviewer: string;
  pii: Record<string, number>; createdAt: string;
  locked: boolean; turnCount: number; speakers: string[]; samples: Record<string, string>; durationSec: number | null;
}

export interface Study {
  id: string; title: string; goal: string | null; isDemo: boolean; createdAt: string;
  hypotheses: { id: string; code: string; text: string }[];
  interviews: InterviewSummary[];
  runs: RunShort[];
}

export interface Turn { index: number; speaker: string; start: number | null; text: string }
export interface Interview { id: string; filename: string; title: string | null; interviewer: string; turns: Turn[] }

export interface UploadResult { filename: string; ok: boolean; error?: string; interviewId?: string }

export interface ObservationView {
  id: string; quote: string; summary: string; type: ObsType; quoteStatus: QuoteStatus; score: number;
  speaker: string | null; modelQuote: string | null;
  turnIndex: number | null; start: number | null; end: number | null; timecode: number | null;
  interview: { id: string; n: number; filename: string; title: string | null } | null;
}

export interface RunStep {
  id: string; name: string; order: number; status: StepStatus; attempts: number; error: string | null;
  meta: Record<string, number> | null; startedAt: string | null; finishedAt: string | null;
  interview: { n: number; filename: string } | null;
}

export interface Theme {
  id: string; title: string; description: string; respondentCount: number; isSignal: boolean; order: number;
  observations: ObservationView[];
}

export interface HypothesisView {
  code: string; text: string; verdict: Verdict; rationale: string;
  /** Счёт по цитатам считает код; mismatch — вердикт модели с ним не сходится. */
  count: { forN: number; againstN: number; total: number; mismatch: boolean };
  /** Номера интервью, которые модель упомянула в обосновании, но цитат оттуда к гипотезе нет. */
  unquoted: number[]; excludedFrom: number[];
  support: ObservationView[]; refute: ObservationView[];
}

export interface RunReport {
  id: string; status: RunStatus; provider: string; model: string; error: string | null;
  createdAt: string; finishedAt: string | null;
  study: { id: string; title: string; goal: string | null; isDemo: boolean };
  steps: RunStep[]; themes: Theme[]; hypotheses: HypothesisView[];
  review: ObservationView[]; excluded: ObservationView[];
  unthemed: ObservationView[]; rejected: ObservationView[];
  stats: {
    observations: number; exact: number; fuzzy: number; rejected: number;
    llmCalls: number; llmFailedCalls: number; inputTokens: number; outputTokens: number; costUsd: number; llmTimeMs: number;
  };
}

/** Понятный текст ошибки из ответа Nest ({ message }) или сети. */
export function errorText(e: unknown): string {
  const err = e as { data?: { message?: unknown }; statusCode?: number; message?: string };
  // 502–504 отдаёт прокси, когда API не поднят: его текст «Bad Gateway» человеку ничего не скажет.
  // Обрыв сети useAsyncData заворачивает в ошибку с кодом 500, узнаём его по тексту ofetch.
  const code = err?.statusCode;
  if (!code || /<no response>/.test(err.message ?? '') || [502, 503, 504].includes(code))
    return 'Сервер не отвечает. Проверьте, что API запущен, и попробуйте ещё раз.';
  if (code >= 500) return 'Ошибка на сервере. Попробуйте ещё раз через минуту.';
  const m = err?.data?.message;
  if (typeof m === 'string') return m.replace(/^Прогон/, 'Разбор');
  if (Array.isArray(m)) return m.join('; ');
  return err?.message ?? 'Что-то пошло не так';
}

export const isNotFound = (e: unknown) => (e as { statusCode?: number } | null)?.statusCode === 404;

// В локальном режиме запоминаем свои исследования для списка. Доступ на публичном стенде ограничивает API.
const MY_KEY = 'my-studies';
export const myStudies = {
  get: (): string[] => {
    if (!import.meta.client) return [];
    try { return JSON.parse(localStorage.getItem(MY_KEY) ?? '[]') as string[]; } catch { return []; }
  },
  add: (id: string) => {
    try { localStorage.setItem(MY_KEY, JSON.stringify([...new Set([...myStudies.get(), id])])); } catch { /* приватный режим */ }
  },
  remove: (id: string) => {
    try { localStorage.setItem(MY_KEY, JSON.stringify(myStudies.get().filter((x) => x !== id))); } catch { /* приватный режим */ }
  },
};

/** Демо и исследования из этого браузера. */
export const visibleStudies = (list: StudyListItem[] | null | undefined) => {
  const mine = myStudies.get();
  return list?.filter((s) => s.isDemo || mine.includes(s.id));
};

export const api = <T>(path: string, opts: Parameters<typeof $fetch>[1] = {}) => $fetch<T>(`/api${path}`, opts as never);

export interface Capabilities {
  demoOnly: boolean;
  runMode: 'demo' | 'unconfigured' | 'password' | 'ready';
}

export const useCapabilities = () => useNuxtData<Capabilities>('capabilities').data;

// Пароль живёт только в памяти текущей вкладки.
export const useRunPassword = () => useState('run-password', () => '');

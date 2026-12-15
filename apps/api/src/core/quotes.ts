import type { Turn } from './types.js';

/**
 * Проверка цитат: каждая цитата от LLM ищется в исходной (замаскированной) расшифровке.
 * exact — нашлась дословно (с точностью до регистра, ё/е, пунктуации и пробелов);
 * fuzzy — похожа на кусок реплики на ≥ FUZZY_MIN или потеряла отрицание, требует проверки;
 * interviewer — это слова интервьюера, а не респондента;
 * not_found — выдумана или пересказана, отбрасываем.
 */
export const FUZZY_MIN = 0.9;
const MIN_QUOTE_CHARS = 8;

export type QuoteStatus = 'exact' | 'fuzzy' | 'interviewer' | 'not_found';

export interface QuoteMatch {
  status: QuoteStatus;
  score: number;
  turnIndex?: number;
  /** Позиции в исходном тексте реплики: text.slice(start, end) — то, что подсвечиваем. */
  start?: number;
  end?: number;
}

export interface Normalized {
  norm: string;
  /** map[i] — индекс символа исходной строки, из которого получился norm[i]. */
  map: number[];
}

/** Посимвольно, чтобы сохранить карту позиций (цепочка replace() её теряет). */
export function normalize(s: string): Normalized {
  let norm = '';
  const map: number[] = [];
  let pendingSpace = false;
  for (let i = 0; i < s.length; i++) {
    let ch = s[i]!.toLowerCase();
    if (ch === 'ё') ch = 'е';
    if (/[\p{L}\p{N}]/u.test(ch)) {
      if (pendingSpace && norm.length > 0) {
        norm += ' ';
        map.push(i);
      }
      norm += ch;
      map.push(i);
      pendingSpace = false;
    } else {
      pendingSpace = true;
    }
  }
  return { norm, map };
}

export function similarity(a: string, b: string): number {
  if (a === b) return 1;
  const n = a.length;
  const m = b.length;
  if (!n || !m) return 0;
  let prev = Array.from({ length: m + 1 }, (_, j) => j);
  for (let i = 1; i <= n; i++) {
    const cur = [i];
    for (let j = 1; j <= m; j++) {
      cur[j] = Math.min(prev[j]! + 1, cur[j - 1]! + 1, prev[j - 1]! + (a[i - 1] === b[j - 1] ? 0 : 1));
    }
    prev = cur;
  }
  return 1 - prev[m]! / Math.max(n, m);
}

function toOriginal(n: Normalized, normStart: number, normEnd: number) {
  return { start: n.map[normStart]!, end: n.map[normEnd - 1]! + 1 };
}

// «Хочу платить» дословно встречается в «не хочу платить», но меняет смысл.
// В таком случае подсвечиваем фрагмент вместе с отрицанием и исключаем из выводов.
function checkNegation(m: QuoteMatch, turn: Turn): QuoteMatch {
  const prefix = turn.text.slice(0, m.start).match(/(?<![\p{L}\p{N}])(?:не|ни)\s+$/iu);
  if (!prefix) return m;
  const start = prefix.index!;
  const length = m.end! - start;
  return { ...m, status: 'fuzzy', start, score: Math.min(m.score, 1 - prefix[0].length / length) };
}

function findExact(quote: string, turn: Turn): QuoteMatch | null {
  const nt = normalize(turn.text);
  // Только по границам слов: иначе обрезанное «пофи» засчитывается как дословное «пофиг»
  for (let idx = nt.norm.indexOf(quote); idx !== -1; idx = nt.norm.indexOf(quote, idx + 1)) {
    const end = idx + quote.length;
    if ((idx === 0 || nt.norm[idx - 1] === ' ') && (end === nt.norm.length || nt.norm[end] === ' ')) {
      return { status: 'exact', score: 1, turnIndex: turn.index, ...toOriginal(nt, idx, end) };
    }
  }
  return null;
}

function findFuzzy(quote: string, turn: Turn): QuoteMatch | null {
  const nt = normalize(turn.text);
  const qTokens = quote.split(' ');
  const qSet = new Set(qTokens);
  // Начала токенов в нормализованной строке
  const starts: number[] = [];
  for (let i = 0; i < nt.norm.length; i++) if (i === 0 || nt.norm[i - 1] === ' ') starts.push(i);
  const tokenEnd = (t: number) => (t + 1 < starts.length ? starts[t + 1]! - 1 : nt.norm.length);

  let best: QuoteMatch | null = null;
  for (let size = Math.max(1, qTokens.length - 2); size <= qTokens.length + 2; size++) {
    for (let t = 0; t + size <= starts.length; t++) {
      const s = starts[t]!;
      const e = tokenEnd(t + size - 1);
      const window = nt.norm.slice(s, e);
      // Дешёвый фильтр до Левенштейна: в окне должна быть большая часть слов цитаты.
      const shared = window.split(' ').filter((w) => qSet.has(w)).length;
      if (shared < qTokens.length * 0.6) continue;
      const score = similarity(window, quote);
      if (score >= FUZZY_MIN && (!best || score > best.score)) {
        best = { status: 'fuzzy', score, turnIndex: turn.index, ...toOriginal(nt, s, e) };
      }
    }
  }
  return best;
}

export function verifyQuote(
  quote: string,
  turns: Turn[],
  interviewer: string,
  hintTurnIndex?: number,
): QuoteMatch {
  const q = normalize(quote).norm;
  if (q.length < MIN_QUOTE_CHARS) return { status: 'not_found', score: 0 };

  // Сначала реплика, которую назвала модель, потом остальные.
  const ordered = [...turns].sort((a, b) => Number(b.index === hintTurnIndex) - Number(a.index === hintTurnIndex));
  const respondent = ordered.filter((t) => t.speaker !== interviewer);

  for (const t of respondent) {
    const m = findExact(q, t);
    if (m) return checkNegation(m, t);
  }
  for (const t of ordered.filter((t) => t.speaker === interviewer)) {
    const m = findExact(q, t);
    if (m) return { ...m, status: 'interviewer' };
  }
  let best: QuoteMatch | null = null;
  for (const t of respondent) {
    const m = findFuzzy(q, t);
    if (!m) continue;
    const candidate = checkNegation(m, t);
    if (!best || candidate.score > best.score) best = candidate;
  }
  return best ?? { status: 'not_found', score: 0 };
}

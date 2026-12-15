export type Verdict = 'supported' | 'refuted' | 'mixed' | 'no_data';

export interface VerdictCount {
  /** Интервью, где есть цитата «за». */
  forN: number;
  /** Интервью, где есть цитата «против». */
  againstN: number;
  /** Всего интервью в этом разборе. */
  total: number;
  /** Вердикт модели не сходится со счётом по цитатам. */
  mismatch: boolean;
}

/**
 * Счёт по гипотезе считает код, а не модель: сколько разных интервью дали цитату «за» и «против».
 * Так вердикт модели можно проверить глазами, а расхождение видно сразу.
 */
export function countVerdict(
  verdict: Verdict,
  support: { interviewId: string }[],
  refute: { interviewId: string }[],
  total: number,
): VerdictCount {
  const forN = new Set(support.map((o) => o.interviewId)).size;
  const againstN = new Set(refute.map((o) => o.interviewId)).size;
  // «Подтверждается» — за больше половины интервью и минимум вдвое больше, чем против; «опровергается» — наоборот.
  const clear = (yes: number, no: number) => yes > total / 2 && yes >= 2 * no;
  let expected: Verdict = 'no_data';
  if (clear(forN, againstN)) expected = 'supported';
  else if (clear(againstN, forN)) expected = 'refuted';
  else if (forN && againstN) expected = 'mixed';
  return { forN, againstN, total, mismatch: verdict !== expected };
}

/** Модель ссылается на наблюдения внутренними id «(o5, o73)» — читателю отчёта они ничего не говорят. */
export const stripRefs = (text: string) => text.replace(/\s*\((?:\s*[oо]\d+\s*,?)+\)/g, '') // модель пишет id и латинской, и кириллической «о»;

/**
 * Номера интервью, которые модель упомянула в обосновании («И4 готов платить…»), но цитат оттуда к гипотезе не привела.
 * Такой довод нельзя проверить по отчёту — показываем его так же, как расхождение со счётом.
 */
export function unquotedMentions(rationale: string, quotedNs: number[]): number[] {
  const quoted = new Set(quotedNs);
  const mentioned = [...rationale.matchAll(/(?<![\p{L}\d])И(\d{1,2})(?!\d)/gu)].map((m) => Number(m[1]));
  return [...new Set(mentioned)].filter((n) => !quoted.has(n)).sort((a, b) => a - b);
}

/** Коды гипотез сортируем по номеру: строковый порядок ставит H10 перед H2. */
export const byCode = (a: { code: string }, b: { code: string }) => a.code.localeCompare(b.code, 'en', { numeric: true });

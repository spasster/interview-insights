export type Verdict = 'supported' | 'refuted' | 'mixed' | 'no_data';

export interface VerdictCount {
  /** Интервью, где есть цитата «за». */
  forN: number;
  /** Интервью, где есть цитата «против». */
  againstN: number;
  /** Всего интервью в исследовании. */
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
  const mismatch =
    (verdict === 'supported' && !clear(forN, againstN)) ||
    (verdict === 'refuted' && !clear(againstN, forN)) ||
    (verdict === 'mixed' && (forN === 0 || againstN === 0)) ||
    (verdict === 'no_data' && forN + againstN >= Math.max(2, Math.ceil(total / 2)));
  return { forN, againstN, total, mismatch };
}

/** Модель ссылается на наблюдения внутренними id «(o5, o73)» — читателю отчёта они ничего не говорят. */
export const stripRefs = (text: string) => text.replace(/\s*\((?:\s*o\d+\s*,?)+\)/g, '');

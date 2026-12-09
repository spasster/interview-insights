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
  // «Подтверждается» — за больше половины интервью и против не больше одного; «опровергается» — наоборот.
  const majority = (n: number) => n > total / 2;
  const mismatch =
    (verdict === 'supported' && !(majority(forN) && againstN <= 1)) ||
    (verdict === 'refuted' && !(majority(againstN) && forN <= 1)) ||
    (verdict === 'mixed' && (forN === 0 || againstN === 0)) ||
    (verdict === 'no_data' && forN + againstN >= Math.max(2, Math.ceil(total / 2)));
  return { forN, againstN, total, mismatch };
}

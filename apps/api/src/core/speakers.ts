import type { Turn } from './types.js';

export interface SpeakerStat {
  speaker: string;
  turns: number;
  questionShare: number;
  avgChars: number;
}

export function speakerStats(turns: Turn[]): SpeakerStat[] {
  const by = new Map<string, Turn[]>();
  for (const t of turns) by.set(t.speaker, [...(by.get(t.speaker) ?? []), t]);
  return [...by.entries()].map(([speaker, ts]) => ({
    speaker,
    turns: ts.length,
    questionShare: ts.filter((t) => t.text.includes('?')).length / ts.length,
    avgChars: ts.reduce((n, t) => n + t.text.length, 0) / ts.length,
  }));
}

/**
 * Интервьюер — тот, кто чаще спрашивает и говорит короче.
 * Это догадка: в интерфейсе её можно поправить.
 */
export function guessInterviewer(turns: Turn[]): string {
  const stats = speakerStats(turns).filter((s) => s.turns >= 2);
  const maxAvg = Math.max(...stats.map((s) => s.avgChars), 1);
  const score = (s: SpeakerStat) => s.questionShare - 0.3 * (s.avgChars / maxAvg);
  return stats.sort((a, b) => score(b) - score(a))[0]!.speaker;
}

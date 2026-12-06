import { emptyCounts, maskPii, type PiiCounts } from './mask.js';
import { parseFile } from './parse.js';
import { guessInterviewer } from './speakers.js';
import type { FileFormat, Turn } from './types.js';

export interface PreparedInterview {
  format: FileFormat;
  title: string | null;
  turns: Turn[];
  interviewer: string;
  pii: PiiCounts;
}

/**
 * Загрузка файла: парсинг → обезличивание меток спикеров → маскировка ПДн.
 * Делается синхронно при загрузке, чтобы оригинал с ПДн нигде не сохранялся.
 */
export async function prepareInterview(filename: string, buf: Uint8Array): Promise<PreparedInterview> {
  const { format, transcript } = await parseFile(filename, buf);

  // Метки вида «Анна Петрова» — тоже ПДн: заменяем на «Спикер N» по порядку появления.
  const labels = new Map<string, string>();
  for (const t of transcript.turns) if (!labels.has(t.speaker)) labels.set(t.speaker, `Спикер ${labels.size + 1}`);

  const pii = emptyCounts();
  const turns = transcript.turns.map((t) => ({ ...t, speaker: labels.get(t.speaker)!, text: maskPii(t.text, pii).text }));
  const title = transcript.title ? maskPii(transcript.title, pii).text : null;

  return { format, title, turns, interviewer: guessInterviewer(turns), pii };
}

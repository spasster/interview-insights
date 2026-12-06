import type { Turn } from './types.js';

/**
 * Режем расшифровку по репликам (не посреди фразы). Соседние куски перекрываются
 * на `overlap` реплик, чтобы мысль на границе не потерялась; дубли наблюдений
 * потом убираются по (реплика, цитата).
 * ~10 000 символов русского текста ≈ 3–4 тыс. токенов.
 */
export function chunkTurns(turns: Turn[], maxChars = 10_000, overlap = 2): Turn[][] {
  const chunks: Turn[][] = [];
  let start = 0;
  while (start < turns.length) {
    let end = start;
    let size = 0;
    while (end < turns.length && (end === start || size + turns[end]!.text.length <= maxChars)) {
      size += turns[end]!.text.length;
      end++;
    }
    chunks.push(turns.slice(start, end));
    if (end >= turns.length) break;
    start = Math.max(end - overlap, start + 1);
  }
  return chunks;
}

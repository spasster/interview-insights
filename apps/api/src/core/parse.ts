import mammoth from 'mammoth';
import { InputError, type FileFormat, type Transcript, type Turn } from './types.js';

export const MAX_FILE_BYTES = 5 * 1024 * 1024;
const MIN_TURNS = 6;
const MIN_CHARS = 500;

const TS = String.raw`(?:\d{1,2}:)?\d{1,2}:\d{2}(?:[.,]\d{1,3})?`;
// Метка спикера: «Спикер 1», «Интервьюер», «Анна К.» — с заглавной, до 4 слов.
const SPEAKER = String.raw`[A-ZА-ЯЁ][\p{L}\d.'-]*(?: [\p{L}\d.'-]+){0,3}`;

const LINE_PATTERNS: { re: RegExp; ts: number; sp: number; text: number }[] = [
  // [00:00:10] Спикер 1: текст
  { re: new RegExp(`^\\[?(${TS})\\]?\\s+(${SPEAKER})\\s*:\\s*(.*)$`, 'u'), ts: 1, sp: 2, text: 3 },
  // Спикер 1 (00:00:10): текст  /  Спикер 1 [00:00:10] текст
  { re: new RegExp(`^(${SPEAKER})\\s*[\\[(](${TS})[\\])]\\s*:?\\s*(.*)$`, 'u'), ts: 2, sp: 1, text: 3 },
  // Спикер 1 00:00:10   (текст на следующих строках, формат Толка/Zoom)
  { re: new RegExp(`^(${SPEAKER})\\s+(${TS})\\s*$`, 'u'), ts: 2, sp: 1, text: 0 },
  // Спикер 1: текст
  { re: new RegExp(`^(${SPEAKER})\\s*:\\s*(.*)$`, 'u'), ts: 0, sp: 1, text: 2 },
];

export function parseTimecode(tc: string): number {
  const parts = tc.split(/[.,]/)[0]!.split(':').map(Number);
  return parts.reduce((acc, n) => acc * 60 + n, 0);
}

export function detectFormat(filename: string): FileFormat {
  const ext = filename.toLowerCase().split('.').pop();
  if (ext === 'txt' || ext === 'vtt' || ext === 'docx') return ext;
  throw new InputError('Формат не поддерживается: нужен .txt, .vtt или .docx');
}

/** UTF-8, а если файл не в UTF-8 — Windows-1251 (частый случай у выгрузок из Word на Windows). */
export function decodeText(buf: Uint8Array): string {
  let text: string;
  try {
    text = new TextDecoder('utf-8', { fatal: true }).decode(buf);
  } catch {
    text = new TextDecoder('windows-1251').decode(buf);
  }
  return text.replace(/^﻿/, '').replace(/\r\n?/g, '\n');
}

export function parseText(raw: string): Transcript {
  const lines = raw.split('\n').map((l) => l.trim()).filter(Boolean);
  // Настоящий спикер встречается несколько раз; разовое «Я думаю так: …» — это продолжение реплики.
  const counts = new Map<string, number>();
  for (const line of lines) {
    const m = matchLine(line);
    if (m) counts.set(m.speaker, (counts.get(m.speaker) ?? 0) + 1);
  }
  const turns: Turn[] = [];
  let title: string | null = null;

  for (const line of lines) {
    const m = matchLine(line);
    if (m && (counts.get(m.speaker) ?? 0) >= 2) {
      turns.push({ index: turns.length, speaker: m.speaker, start: m.start, text: m.text });
    } else if (turns.length > 0) {
      const last = turns[turns.length - 1]!;
      last.text = last.text ? `${last.text} ${line}` : line;
    } else if (title === null) {
      title = line;
    }
  }
  return { title, turns: turns.filter((t) => t.text.length > 0).map((t, i) => ({ ...t, index: i })) };
}

function matchLine(line: string): { speaker: string; start: number | null; text: string } | null {
  for (const p of LINE_PATTERNS) {
    const m = p.re.exec(line);
    if (!m) continue;
    return {
      speaker: m[p.sp]!.trim(),
      start: p.ts ? parseTimecode(m[p.ts]!) : null,
      text: p.text ? m[p.text]!.trim() : '',
    };
  }
  return null;
}

export function parseVtt(raw: string): Transcript {
  const blocks = raw.split(/\n{2,}/);
  const turns: Turn[] = [];
  for (const block of blocks) {
    const lines = block.split('\n').map((l) => l.trim()).filter(Boolean);
    const timingIdx = lines.findIndex((l) => l.includes('-->'));
    if (timingIdx === -1) continue; // WEBVTT, NOTE, STYLE
    const start = parseTimecode(lines[timingIdx]!.split('-->')[0]!.trim());
    let body = lines.slice(timingIdx + 1).join(' ');
    let speaker = 'Без спикера';
    const voice = /<v(?:\.[^ >]+)?\s+([^>]+)>/.exec(body);
    if (voice) {
      speaker = voice[1]!.trim();
    } else {
      const named = new RegExp(`^(${SPEAKER})\\s*:\\s*`, 'u').exec(body);
      if (named) {
        speaker = named[1]!.trim();
        body = body.slice(named[0].length);
      }
    }
    const text = body.replace(/<[^>]+>/g, '').trim();
    if (!text) continue;
    const last = turns[turns.length - 1];
    if (last && last.speaker === speaker) last.text += ` ${text}`;
    else turns.push({ index: turns.length, speaker, start, text });
  }
  return { title: null, turns };
}

/** Проверка, что получился диалог, а не случайный текст. */
export function validateTranscript(t: Transcript): void {
  const chars = t.turns.reduce((n, x) => n + x.text.length, 0);
  if (t.turns.length === 0 || chars === 0) throw new InputError('Файл пустой или в нём не найдено реплик');
  const speakers = new Set(t.turns.map((x) => x.speaker));
  if (speakers.size < 2)
    throw new InputError('Не найдено двух спикеров. Ожидаются строки вида «Спикер 1: текст» или «[00:01:20] Анна: текст»');
  if (t.turns.length < MIN_TURNS || chars < MIN_CHARS)
    throw new InputError(
      `Слишком короткая расшифровка: реплик — ${t.turns.length}, символов — ${chars}. Нужно от ${MIN_TURNS} реплик и ${MIN_CHARS} символов`,
    );
}

export async function parseFile(filename: string, buf: Uint8Array): Promise<{ format: FileFormat; transcript: Transcript }> {
  const format = detectFormat(filename);
  if (buf.byteLength === 0) throw new InputError('Файл пустой');
  if (buf.byteLength > MAX_FILE_BYTES) throw new InputError('Файл больше 5 МБ');

  let transcript: Transcript;
  if (format === 'docx') {
    let raw: string;
    try {
      raw = (await mammoth.extractRawText({ buffer: Buffer.from(buf) })).value;
    } catch {
      throw new InputError('Не удалось прочитать .docx: файл повреждён или это не Word-документ');
    }
    transcript = parseText(raw.replace(/\r\n?/g, '\n'));
  } else {
    const raw = decodeText(buf);
    transcript = format === 'vtt' ? parseVtt(raw) : parseText(raw);
  }
  validateTranscript(transcript);
  return { format, transcript };
}

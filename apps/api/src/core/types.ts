/** Одна реплика расшифровки. */
export interface Turn {
  index: number;
  speaker: string;
  /** Секунды от начала записи, если в файле был таймкод. */
  start: number | null;
  text: string;
}

export interface Transcript {
  /** Первая строка-заголовок, если она была (например, «Интервью 1. 17.11.2026, МТС Линк»). */
  title: string | null;
  turns: Turn[];
}

export type FileFormat = 'txt' | 'vtt' | 'docx';

/** Ошибка во входных данных, которую можно показать пользователю как есть. */
export class InputError extends Error {}

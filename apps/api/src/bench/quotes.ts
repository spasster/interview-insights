import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { z } from 'zod';
import { prepareInterview, type PreparedInterview } from '../core/prepare.js';
import { verifyQuote, type QuoteStatus } from '../core/quotes.js';
import { ClaudeCliProvider } from '../llm/claude-cli.provider.js';
import { OpenAiCompatibleProvider } from '../llm/openai-compatible.provider.js';

// Мини-бенчмарк проверки цитат на демо-интервью Disco.
//   node dist/bench/quotes.js [-v]       — синтетика (-v: показать промахи): настоящие и испорченные цитаты, бесплатно, без LLM
//   node dist/bench/quotes.js chat sonnet — один промпт в чат-модель (подписка, claude -p), её цитаты через нашу проверку
//   node dist/bench/quotes.js chat lmstudio:qwen3.5-9b-mlx — то же на локальной модели в LM Studio
// Печатает Markdown-таблицы.

const DIR = join(import.meta.dirname, '../../../../demo/disco-ege/interviews');
const files = readdirSync(DIR).filter((f) => f.endsWith('.txt')).sort();
const interviews: (PreparedInterview & { file: string })[] = [];
for (const f of files) interviews.push({ file: f, ...(await prepareInterview(f, readFileSync(join(DIR, f)))) });

const VERBOSE = process.argv.includes('-v');
const STATUSES: QuoteStatus[] = ['exact', 'fuzzy', 'interviewer', 'not_found'];
const row = (cells: (string | number)[]) => `| ${cells.join(' | ')} |`;

// Детерминированный ГПСЧ, чтобы набор был одинаковым при каждом запуске
let seed = 42;
const rnd = () => ((seed = (seed * 1103515245 + 12345) % 2 ** 31) / 2 ** 31);
const int = (a: number, b: number) => a + Math.floor(rnd() * (b - a + 1));
const pick = <T>(xs: T[]) => xs[Math.floor(rnd() * xs.length)]!;

const words = (s: string) => s.split(/\s+/).filter(Boolean);
const respondentTurns = (iv: PreparedInterview, min: number) =>
  iv.turns.filter((t) => t.speaker !== iv.interviewer && words(t.text).length >= min);

/** Как модель «чуть поправила» цитату: регистр, кавычки, точка в конце, ё → е. Должна остаться exact. */
function surface(q: string) {
  let s = q.replace(/ё/g, 'е');
  if (rnd() < 0.5) s = s[0]!.toUpperCase() + s.slice(1);
  if (rnd() < 0.5) s = `«${s.replace(/[.,!?…]+$/, '')}»`;
  return s;
}

/** Опечатка распознавания или модели: выкинуть букву в одном длинном слове. */
function typo(ws: string[]) {
  const letters = (w: string) => [...w].flatMap((ch, k) => (/\p{L}/u.test(ch) ? [k] : []));
  const idx = ws.map((w, i) => (letters(w).length >= 6 ? i : -1)).filter((i) => i >= 0);
  const i = idx.length ? pick(idx) : 0;
  const w = ws[i]!;
  // Буква из середины слова, не знак препинания: убранная точка в «это..» опечаткой не считается
  const c = pick(letters(w).slice(1, -1));
  return ws.map((x, j) => (j === i ? w.slice(0, c) + w.slice(c + 1) : x));
}

interface Case { kind: string; quote: string; iv: PreparedInterview }
const cases: Case[] = [];
const PER = 20; // на интервью и вид

for (const iv of interviews) {
  const others = interviews.filter((o) => o !== iv);
  const otherWords = others.flatMap((o) => respondentTurns(o, 1).flatMap((t) => words(t.text))).filter((w) => /^\p{L}{5,}$/u.test(w));
  // Замена на другое слово: «[ИМЯ]» на «[ИМЯ]» — не пересказ
  const other = (w: string) => { let x = pick(otherWords); while (x.toLowerCase() === w.toLowerCase()) x = pick(otherWords); return x; };
  for (let n = 0; n < PER; n++) {
    const t = words(pick(respondentTurns(iv, 18)).text);
    const len = int(6, 14);
    const at = int(0, t.length - len);
    const slice = t.slice(at, at + len);

    cases.push({ kind: 'Дословная (с правкой регистра, кавычек, ё)', quote: surface(slice.join(' ')), iv });
    cases.push({ kind: 'Опечатка в одном слове', quote: typo(slice).join(' '), iv });

    // Склейка: начало и конец мысли без середины — так ошиблась модель на демо
    const a = int(4, 7), gap = int(3, 6), b = int(4, 7);
    const st = int(0, Math.max(0, t.length - a - gap - b));
    cases.push({ kind: 'Склейка двух кусков без середины', quote: [...t.slice(st, st + a), ...t.slice(st + a + gap, st + a + gap + b)].join(' '), iv });

    // Пересказ: два слова заменены словами из других интервью
    const sub = [...slice];
    const i1 = int(0, sub.length - 1);
    let i2 = int(0, sub.length - 1);
    if (i2 === i1) i2 = (i1 + sub.length / 2) % sub.length | 0;
    sub[i1] = other(sub[i1]!);
    sub[i2] = other(sub[i2]!);
    cases.push({ kind: 'Пересказ: 2 слова заменены', quote: sub.join(' '), iv });
    // Пограничный случай: одно слово заменено. Дословной считать нельзя, но и выкидывать молча жалко — fuzzy, на проверку
    const one = [...slice];
    const oi = int(0, one.length - 1);
    one[oi] = other(one[oi]!);
    cases.push({ kind: 'Пересказ: 1 слово заменено', quote: one.join(' '), iv });

    const it = words(pick(iv.turns.filter((x) => x.speaker === iv.interviewer && words(x.text).length >= 10)).text);
    const il = int(6, Math.min(12, it.length));
    const ia = int(0, it.length - il);
    cases.push({ kind: 'Слова интервьюера', quote: it.slice(ia, ia + il).join(' '), iv });

    const ft = words(pick(respondentTurns(pick(others), 18)).text);
    const fa = int(0, ft.length - 10);
    cases.push({ kind: 'Цитата из другого интервью', quote: ft.slice(fa, fa + 10).join(' '), iv });
  }
}

// Что считаем правильным ответом проверки
const EXPECT: Record<string, QuoteStatus[]> = {
  'Дословная (с правкой регистра, кавычек, ё)': ['exact'],
  'Опечатка в одном слове': ['fuzzy'],
  'Склейка двух кусков без середины': ['not_found'],
  'Пересказ: 2 слова заменены': ['not_found'],
  'Пересказ: 1 слово заменено': ['fuzzy', 'not_found'],
  'Слова интервьюера': ['interviewer'],
  'Цитата из другого интервью': ['not_found'],
};

function synthetic() {
  const kinds = [...new Set(cases.map((c) => c.kind))];
  const out = [row(['Вид цитаты', 'Всего', ...STATUSES, 'Верно']), row(Array(STATUSES.length + 3).fill('---'))];
  let falseExact = 0;
  for (const k of kinds) {
    const cnt = Object.fromEntries(STATUSES.map((s) => [s, 0])) as Record<QuoteStatus, number>;
    const cs = cases.filter((c) => c.kind === k);
    for (const c of cs) {
      const st = verifyQuote(c.quote, c.iv.turns, c.iv.interviewer).status;
      cnt[st]++;
      if (VERBOSE && !EXPECT[k]!.includes(st)) console.error(`${k} → ${st}: «${c.quote}»`);
    }
    const ok = EXPECT[k]!.reduce((s, x) => s + cnt[x], 0);
    if (k !== 'Дословная (с правкой регистра, кавычек, ё)') falseExact += cnt.exact;
    out.push(row([k, cs.length, ...STATUSES.map((s) => cnt[s]), `${Math.round((ok / cs.length) * 100)}%`]));
  }
  out.push('', `Испорченных цитат, принятых как дословные: ${falseExact} из ${cases.length - cases.length / kinds.length}.`);
  console.log(out.join('\n'));
}

// Чат-модель: всё в один промпт, как сделал бы исследователь без сервиса. Тексты те же, что видит пайплайн, — после маскировки.
async function chat(model: string) {
  const transcript = interviews
    .map((iv, i) => `### Интервью ${i + 1}\n` + iv.turns.map((t) => `${t.speaker}: ${t.text}`).join('\n'))
    .join('\n\n');
  const schema = z.object({
    themes: z.array(z.object({
      title: z.string(),
      quotes: z.array(z.object({ interview: z.number().int(), quote: z.string() })),
    })),
  });
  const { $schema: _, ...jsonSchema } = z.toJSONSchema(schema) as Record<string, unknown>;
  const provider = model.startsWith('lmstudio:')
    ? new OpenAiCompatibleProvider('lmstudio', 'http://localhost:1234/v1', model.slice(9), '', true)
    : new ClaudeCliProvider(model);
  const t0 = Date.now();
  const res = await provider.complete({
    system: 'Ты помогаешь UX-исследователю.',
    prompt: `Ниже 5 расшифровок интервью со школьниками и родителями про подготовку к ЕГЭ. Выдели 6–8 главных тем. К каждой теме приведи 3–4 дословные цитаты респондентов (не интервьюера) с номером интервью.\n\n${transcript}`,
    schema,
    jsonSchema,
    maxTokens: 8000,
    mock: () => ({ themes: [] }),
  }, AbortSignal.timeout(10 * 60_000));
  const data = schema.parse(res.data);

  const cnt = Object.fromEntries([...STATUSES, 'wrong_interview'].map((s) => [s, 0])) as Record<string, number>;
  const misses: string[] = [];
  for (const th of data.themes) for (const q of th.quotes) {
    const iv = interviews[q.interview - 1];
    const m = iv ? verifyQuote(q.quote, iv.turns, iv.interviewer) : { status: 'not_found' as const };
    // Не нашлась в названном интервью, но есть в другом — модель перепутала источник
    if (m.status === 'not_found' && interviews.some((o) => verifyQuote(q.quote, o.turns, o.interviewer).status === 'exact')) {
      cnt.wrong_interview!++;
      misses.push(`- не то интервью (И${q.interview}): «${q.quote}»`);
    } else {
      cnt[m.status]!++;
      if (m.status !== 'exact') misses.push(`- ${m.status}: «${q.quote}» (И${q.interview})`);
    }
  }
  const total = Object.values(cnt).reduce((a, b) => a + b, 0);
  console.log([
    `Модель: ${model}, ${Math.round((Date.now() - t0) / 1000)} с, тем: ${data.themes.length}, цитат: ${total}`,
    '',
    row(['exact', 'fuzzy', 'interviewer', 'not_found', 'не то интервью']),
    row(Array(5).fill('---')),
    row([cnt.exact!, cnt.fuzzy!, cnt.interviewer!, cnt.not_found!, cnt.wrong_interview!]),
    '',
    ...misses,
  ].join('\n'));
}

const [cmd, arg] = process.argv.slice(2);
if (cmd === 'chat') await chat(arg ?? 'sonnet');
else synthetic();

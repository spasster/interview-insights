import { FIRST_NAMES } from './names.js';

/**
 * Маскировка ПДн до отправки текста в LLM. Два слоя:
 * 1) то, что пишется символами: телефоны, почты, ники;
 * 2) то, как это звучит в расшифровке речи: «восемь девятьсот…», «собака майл точка ру»,
 *    «ат тим подчёркивание…», имена, ФИО, «школа сто восемьдесят шестая».
 * Оригинал после маскировки не храним.
 */
export type PiiKind = 'email' | 'phone' | 'nick' | 'fio' | 'name' | 'school';

export const PII_TAG: Record<PiiKind, string> = {
  email: '[ПОЧТА]',
  phone: '[ТЕЛЕФОН]',
  nick: '[НИК]',
  fio: '[ФИО]',
  name: '[ИМЯ]',
  school: '[ШКОЛА]',
};

export type PiiCounts = Record<PiiKind, number>;

export function emptyCounts(): PiiCounts {
  return { email: 0, phone: 0, nick: 0, fio: 0, name: 0, school: 0 };
}

const L = String.raw`[\p{L}\d]`;
const NB = String.raw`(?<![\p{L}\d])`; // начало слова (\b в JS не знает кириллицу)
const NA = String.raw`(?![\p{L}\d])`; // конец слова

const NUM_WORD = String.raw`(?:ноль|нуль|один|одна|два|две|три|четыре|пять|шесть|семь|восемь|девять|десять|одиннадцать|двенадцать|тринадцать|четырнадцать|пятнадцать|шестнадцать|семнадцать|восемнадцать|девятнадцать|двадцать|тридцать|сорок|пятьдесят|шестьдесят|семьдесят|восемьдесят|девяносто|сто|двести|триста|четыреста|пятьсот|шестьсот|семьсот|восемьсот|девятьсот|ту|ван)`;
// Порядковые: «шестьдесят четвёртой», «сто восемьдесят шестая», «двадцать вторая».
const ORD_OR_NUM = String.raw`(?:\d+(?:-?[а-яё]{1,3})?|(?:перв|втор|трет|четв[её]рт|пят|шест|седьм|восьм|девят|десят|одиннадцат|двенадцат|тринадцат|четырнадцат|пятнадцат|шестнадцат|семнадцат|восемнадцат|девятнадцат|двадцат|тридцат|сороков|пятидесят|шестидесят|семидесят|восьмидесят|девяност|сот|двухсот|трехсот|трёхсот|четырехсот|четырёхсот|пятисот|шестисот|семисот|восьмисот|девятисот)[а-яё]*|${NUM_WORD})`;

const SCHOOL = String.raw`(?:школ(?:а|ы|е|у|ой|ою)|гимнази(?:я|и|ю|ей)|лице(?:й|я|е|ю|ем))${NA}`;
const NUM_SEQ = String.raw`${ORD_OR_NUM}${NA}(?:[\s-]+${ORD_OR_NUM}${NA}){0,2}`;
// «в школе восьмого октября» — это дата, а не номер школы.
const NOT_DATE = String.raw`(?![\s-]+${ORD_OR_NUM}${NA})(?!\s*(?:январ|феврал|март|апрел|ма[яе]|июн|июл|август|сентябр|октябр|ноябр|декабр))`;

const RULES: { kind: PiiKind; re: RegExp }[] = [
  // почта символами и голосом: «olga точка vk точка mama собака ямекс точка ру»
  { kind: 'email', re: /[\w.+-]+@[\w-]+(?:\.[\w-]+)+/gu },
  {
    kind: 'email',
    re: new RegExp(
      `${NB}${L}[\\p{L}\\d._-]*(?:\\s+(?:точка|dot)\\s+[\\p{L}\\d._-]+)*\\s+(?:собака|собачка)\\s+[\\p{L}\\d-]+(?:\\s+(?:точка|dot)\\s+\\p{L}+)+`,
      'giu',
    ),
  },
  // телефон цифрами: +7 900 000-45-12, 8-900-000-31-67, 8 (900) 0004512
  { kind: 'phone', re: /(?<!\d)(?:\+7|8)[\s(-]*\d{3}[\s)-]*\d{3}[\s-]*\d{2}[\s-]*\d{2}(?!\d)/g },
  // ник голосом: «ат тим подчёркивание кнайт ноль девять», «кир подчёркивание жуков»
  {
    kind: 'nick',
    re: new RegExp(
      `${NB}(?:(?:ат|at|эт)\\s+)?${L}+(?:\\s*,?\\s+(?:нижнее\\s+)?(?:подч[её]ркивание|дефис)\\s*,?\\s+${L}+)+(?:[\\s,-]+${NUM_WORD}${NA}){0,3}`,
      'giu',
    ),
  },
  // ник символами: @tim, tim_knight09, «вика_про_егэ»
  { kind: 'nick', re: /@[\w.]{3,}/gu },
  { kind: 'nick', re: new RegExp(`${NB}${L}+(?:_${L}+)+`, 'gu') },
  { kind: 'nick', re: /(?<![\p{L}\d])[a-z]{3,}\d{2,}[a-z\d]*(?![\p{L}\d])/giu },
  // ФИО по отчеству: «Ирины Сергеевны Корнеевой», «Ольга Викторовна»
  {
    kind: 'fio',
    re: /(?:[А-ЯЁ][а-яё]+\s+)?[А-ЯЁ][а-яё]+(?:(?:ович|евич|ьич)(?:а|у|ем|е)?|(?:овн|евн|ичн|иничн)(?:а|ы|е|у|ой|ою))(?![\p{L}\d])(?:\s+[А-ЯЁ][а-яё]+)?/gu,
  },
  // школа по номеру: «школа сто восемьдесят шестая», «в шестьдесят четвёртой школе», «в школе, двадцать вторая»
  {
    kind: 'school',
    re: new RegExp(`${NB}${SCHOOL}\\s*,?\\s*(?:(?:номер|№)\\s*)?${NUM_SEQ}${NOT_DATE}`, 'giu'),
  },
  { kind: 'school', re: new RegExp(`${NB}${NUM_SEQ}\\s+${SCHOOL}`, 'giu') },
];

const UNITS: Record<string, number> = { ноль: 0, нуль: 0, один: 1, одна: 1, два: 2, две: 2, три: 3, четыре: 4, пять: 5, шесть: 6, семь: 7, восемь: 8, девять: 9 };
const TEENS = new Set(['десять', 'одиннадцать', 'двенадцать', 'тринадцать', 'четырнадцать', 'пятнадцать', 'шестнадцать', 'семнадцать', 'восемнадцать', 'девятнадцать']);
const TENS = new Set(['двадцать', 'тридцать', 'сорок', 'пятьдесят', 'шестьдесят', 'семьдесят', 'восемьдесят', 'девяносто']);
const HUNDREDS = new Set(['сто', 'двести', 'триста', 'четыреста', 'пятьсот', 'шестьсот', 'семьсот', 'восемьсот', 'девятьсот']);

type NumClass = 'zero' | 'unit' | 'teen' | 'ten' | 'hundred' | 'digits';

function numClass(token: string): NumClass | null {
  const w = token.toLowerCase();
  if (/^\d+$/.test(w)) return 'digits';
  if (w === 'ноль' || w === 'нуль') return 'zero';
  if (w in UNITS) return 'unit';
  if (TEENS.has(w)) return 'teen';
  if (TENS.has(w)) return 'ten';
  if (HUNDREDS.has(w)) return 'hundred';
  return null;
}

/**
 * Телефон словами: ищем подряд идущие числительные (через пробел, запятую, дефис)
 * и считаем, сколько цифр они дают. «восемь девятьсот, ноль-ноль-ноль, сорок два, семнадцать» = 11 цифр.
 */
function maskSpokenPhones(text: string, counts: PiiCounts): string {
  const tokens = [...text.matchAll(/[\p{L}\d+]+/gu)].map((m) => ({ w: m[0], start: m.index!, end: m.index! + m[0].length }));
  const spans: [number, number][] = [];
  let i = 0;
  while (i < tokens.length) {
    let j = i;
    let digits = 0;
    let last: NumClass | null = null;
    const isPlus = tokens[j]!.w.toLowerCase() === 'плюс';
    if (isPlus) j++;
    while (j < tokens.length) {
      const c = numClass(tokens[j]!.w);
      if (!c) break;
      if (j > i && !/^[\s,.-]*$/.test(text.slice(tokens[j - 1]!.end, tokens[j]!.start))) break;
      // Новая группа цифр начинается, если слово не «прибавляется» к предыдущему (девятьсот + шестнадцать = одна группа).
      const joins =
        (c === 'ten' || c === 'teen') ? last === 'hundred' : c === 'unit' ? last === 'hundred' || last === 'ten' : false;
      if (!joins) digits += c === 'digits' ? tokens[j]!.w.length : c === 'hundred' ? 3 : c === 'ten' || c === 'teen' ? 2 : 1;
      last = c;
      j++;
    }
    if (digits >= 10) {
      spans.push([tokens[i]!.start, tokens[j - 1]!.end]);
      i = j;
    } else {
      i++;
    }
  }
  for (const [s, e] of spans.reverse()) text = text.slice(0, s) + PII_TAG.phone + text.slice(e);
  counts.phone += spans.length;
  return text;
}

function maskNames(text: string, counts: PiiCounts): string {
  return text.replace(/(?<![\p{L}\d])[А-ЯЁ][а-яё]+(?![\p{L}\d])/gu, (w) => {
    if (!FIRST_NAMES.has(w)) return w;
    counts.name++;
    return PII_TAG.name;
  });
}

export function maskPii(input: string, counts: PiiCounts = emptyCounts()): { text: string; counts: PiiCounts } {
  let text = input;
  for (const rule of RULES) {
    text = text.replace(rule.re, (m) => {
      // Не маскируем уже замаскированное и не цепляем пустые совпадения.
      if (!m.trim() || m.startsWith('[')) return m;
      counts[rule.kind]++;
      return PII_TAG[rule.kind];
    });
  }
  text = maskSpokenPhones(text, counts);
  text = maskNames(text, counts);
  return { text, counts };
}

import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { chunkTurns } from './chunk.js';
import { maskPii } from './mask.js';
import { decodeText, parseFile, parseText, parseVtt } from './parse.js';
import { prepareInterview } from './prepare.js';
import { guessInterviewer } from './speakers.js';
import { normalize, verifyQuote } from './quotes.js';
import { InputError, type Turn } from './types.js';
import { byCode, countVerdict, stripRefs, unquotedMentions } from './verdict.js';

const DEMO = join(import.meta.dirname, '../../../../demo/disco-ege/interviews');
const demoFiles = readdirSync(DEMO).filter((f) => f.endsWith('.txt'));
const filler = 'Ну вот так мы и готовимся, в целом ничего особенного, обычная подготовка. ';

describe('parse', () => {
  it('разбирает формат «[таймкод] Спикер: текст» и заголовок', () => {
    const t = parseText('Интервью 1\n[00:00:10] Спикер 1: Привет\n[00:01:02] Спикер 2: Здравствуйте\nпродолжение\n[00:01:10] Спикер 1: Ок\n[00:01:15] Спикер 2: Да');
    expect(t.title).toBe('Интервью 1');
    expect(t.turns).toHaveLength(4);
    expect(t.turns[1]).toMatchObject({ speaker: 'Спикер 2', start: 62, text: 'Здравствуйте продолжение' });
  });

  it('разбирает формат Толка/Zoom: «Имя 00:01:02» и текст строкой ниже', () => {
    const t = parseText('Анна К. 00:00:05\nКак готовишься?\n\nПетя 00:00:09\nПо вечерам.\nАнна К. 00:00:15\nА ещё?\nПетя 00:00:20\nЮтуб.');
    expect(t.turns.map((x) => x.speaker)).toEqual(['Анна К.', 'Петя', 'Анна К.', 'Петя']);
    expect(t.turns[1]).toMatchObject({ start: 9, text: 'По вечерам.' });
  });

  it('не считает спикером разовое «Я думаю так: …» внутри реплики', () => {
    const t = parseText('Спикер 1: Как?\nСпикер 2: Сложно.\nЯ думаю так: надо раньше.\nСпикер 1: Понял.\nСпикер 2: Да.');
    expect(t.turns).toHaveLength(4);
    expect(t.turns[1]!.text).toContain('Я думаю так: надо раньше.');
  });

  it('разбирает VTT с <v> и склеивает подряд идущие реплики одного спикера', () => {
    const vtt = 'WEBVTT\n\n1\n00:00:01.000 --> 00:00:03.000\n<v Интервьюер>Привет</v>\n\n2\n00:00:04.000 --> 00:00:06.000\n<v Аня>Привет.</v>\n\n3\n00:00:06.500 --> 00:00:08.000\n<v Аня>Я готова.</v>';
    const t = parseVtt(vtt);
    expect(t.turns).toEqual([
      { index: 0, speaker: 'Интервьюер', start: 1, text: 'Привет' },
      { index: 1, speaker: 'Аня', start: 4, text: 'Привет. Я готова.' },
    ]);
  });

  it('читает файл в Windows-1251', () => {
    const cp1251 = new Uint8Array([0xcf, 0xf0, 0xe8, 0xe2, 0xe5, 0xf2]); // «Привет»
    expect(decodeText(cp1251)).toBe('Привет');
  });

  it('отклоняет неверный формат, пустой файл и не-диалог понятной ошибкой', async () => {
    await expect(parseFile('a.pdf', new Uint8Array([1]))).rejects.toThrow(/\.txt, \.vtt или \.docx/);
    await expect(parseFile('a.txt', new Uint8Array())).rejects.toThrow(/пустой/);
    const monologue = new TextEncoder().encode(filler.repeat(20));
    await expect(parseFile('a.txt', monologue)).rejects.toBeInstanceOf(InputError);
    const docx = new TextEncoder().encode('not a zip');
    await expect(parseFile('a.docx', docx)).rejects.toThrow(/docx/);
  });

  it.each(demoFiles)('демо %s: парсится, таймкоды растут', async (f) => {
    const { transcript } = await parseFile(f, readFileSync(join(DEMO, f)));
    expect(transcript.turns.length).toBeGreaterThan(50);
    const ts = transcript.turns.map((t) => t.start!);
    expect(ts.every((v, i) => i === 0 || v > ts[i - 1]!)).toBe(true);
  });
});

describe('speakers', () => {
  it.each(demoFiles)('демо %s: интервьюер — Спикер 1', async (f) => {
    const p = await prepareInterview(f, readFileSync(join(DEMO, f)));
    expect(p.interviewer).toBe('Спикер 1');
  });

  it('интервьюер — кто чаще спрашивает', () => {
    const turns: Turn[] = ['Как дела?', 'Нормально, готовлюсь понемногу каждый день.', 'А почему?', 'Потому что экзамены скоро.'].map(
      (text, i) => ({ index: i, speaker: i % 2 ? 'Петя' : 'Аня', start: null, text }),
    );
    expect(guessInterviewer(turns)).toBe('Аня');
  });
});

describe('mask', () => {
  const cases: [string, string, string][] = [
    ['телефон цифрами', '+7 900 000-45-12. Это мой.', '[ТЕЛЕФОН]. Это мой.'],
    ['телефон через 8 и дефисы', 'телефон: 8-900-000-31-67.', 'телефон: [ТЕЛЕФОН].'],
    ['телефон словами', 'Восемь девятьсот, ноль-ноль-ноль, сорок два, семнадцать. Ага.', '[ТЕЛЕФОН]. Ага.'],
    ['телефон словами 2', 'пишите. Восемь девятьсот, ноль-ноль-ноль, шестьдесят четыре, ноль восемь. Скиньте', 'пишите. [ТЕЛЕФОН]. Скиньте'],
    ['почта символами', 'пишите на olga@mail.ru, ок', 'пишите на [ПОЧТА], ок'],
    ['почта словами', 'почта svetlana.zhukova73 собака майл точка ру. И', 'почта [ПОЧТА]. И'],
    ['почта словами по точкам', 'olga точка vk точка mama собака ямекс точка ру. С точками', '[ПОЧТА]. С точками'],
    ['ник символами', 'Телега, tim_knight09. Ну', 'Телега, [НИК]. Ну'],
    ['ник словами', 'Ну, ат тим подчёркивание кнайт ноль девять.', 'Ну, [НИК].'],
    ['ник словами с at', 'это at артём подчёркивание ту ноль, ну я', 'это [НИК], ну я'],
    ['ник кириллицей', 'ник «вика_про_егэ», да', 'ник «[НИК]», да'],
    ['ФИО по отчеству', 'занималась у Ирины Сергеевны Корнеевой, ну', 'занималась у [ФИО], ну'],
    ['школа словами', 'Школа сто восемьдесят шестая.', '[ШКОЛА].'],
    ['школа перед словом', 'У нас в шестьдесят четвёртой школе в классе', 'У нас в [ШКОЛА] в классе'],
    ['школа через запятую', 'У нас в школе, двадцать вторая, это в Туле', 'У нас в [ШКОЛА], это в Туле'],
    ['имя в падеже', 'У Димы семьдесят восемь, а Лёхой не зовите', 'У [ИМЯ] семьдесят восемь, а [ИМЯ] не зовите'],
  ];
  it.each(cases)('%s', (_, input, expected) => {
    expect(maskPii(input).text).toBe(expected);
  });

  it('не трогает обычный текст с числами и словами с заглавной', () => {
    const s = 'Вас слышно? Я набрала шестьдесят шесть баллов, проходной двести восемьдесят пять. Тема сложная. Против другого школьника, пять минут. Пробник в школе восьмого октября, в школе двадцать второго ноября.';
    expect(maskPii(s).text).toBe(s);
  });

  it.each(demoFiles)('демо %s: после маскировки не остаётся телефонов, почт и ников', async (f) => {
    const p = await prepareInterview(f, readFileSync(join(DEMO, f)));
    const all = p.turns.map((t) => t.text).join('\n');
    expect(all).not.toMatch(/\d{3}[\s-]*\d{2}[\s-]*\d{2}/);
    expect(all).not.toMatch(/собака|@|_/i);
    expect(all).not.toMatch(/девятьсот, ноль/i);
  });
});

describe('quotes', () => {
  const turns: Turn[] = [
    { index: 0, speaker: 'Спикер 1', start: 0, text: 'Почему ты бросила курс?' },
    { index: 1, speaker: 'Спикер 2', start: 5, text: 'Ну, короче, записи копятся, и я их просто не смотрю. Это как гора посуды.' },
    { index: 2, speaker: 'Спикер 1', start: 9, text: 'То есть дело не в сложности, а в скуке?' },
    { index: 3, speaker: 'Спикер 2', start: 12, text: 'Ну да, скорее скучно. Одно и то же каждый день.' },
  ];

  it('карта позиций указывает на исходный текст', () => {
    const n = normalize('Ну, короче — Ёлка!');
    expect(n.norm).toBe('ну короче елка');
    expect(n.map[n.norm.indexOf('елка')]).toBe(13);
  });

  it('дословная цитата находится с точностью до пунктуации и регистра', () => {
    const m = verifyQuote('записи копятся и я их просто не смотрю', turns, 'Спикер 1', 1);
    expect(m.status).toBe('exact');
    expect(turns[1]!.text.slice(m.start, m.end)).toBe('записи копятся, и я их просто не смотрю');
  });

  it('находит цитату и при неверной подсказке номера реплики', () => {
    expect(verifyQuote('Одно и то же каждый день', turns, 'Спикер 1', 1)).toMatchObject({ status: 'exact', turnIndex: 3 });
  });

  it('выдуманная цитата не проходит', () => {
    expect(verifyQuote('мне не хватает мотивации и поддержки родителей', turns, 'Спикер 1').status).toBe('not_found');
  });

  it('слова интервьюера не засчитываются как цитата респондента', () => {
    expect(verifyQuote('дело не в сложности, а в скуке', turns, 'Спикер 1').status).toBe('interviewer');
  });

  it('цитата с мелкой ошибкой — fuzzy, на проверку', () => {
    const m = verifyQuote('записи копятся и я их просто не смотрб', turns, 'Спикер 1');
    expect(m.status).toBe('fuzzy');
    expect(m.score).toBeGreaterThanOrEqual(0.9);
  });

  it.each(['хочу платить за подписку каждый месяц', 'Я хочу платить за подписку каждый месяц'])(
    'не теряет отрицание при проверке «%s»',
    (quote) => {
      const text = 'Я не хочу платить за подписку каждый месяц.';
      const source = [{ ...turns[1]!, text }];
      const m = verifyQuote(quote, source, 'Спикер 1');
      expect(m.status).toBe('fuzzy');
      expect(text.slice(m.start, m.end)).toContain('не хочу платить');
      expect(verifyQuote('не хочу платить за подписку', source, 'Спикер 1').status).toBe('exact');
    },
  );

  it('потерянный ноль в сумме требует проверки', () => {
    const text = 'Я уже платил за курс 2500 рублей в месяц.';
    const m = verifyQuote(text.replace('2500', '250'), [{ ...turns[1]!, text }], 'Спикер 1');
    expect(m.status).toBe('fuzzy');
    expect(text.slice(m.start, m.end)).toContain('2500');
  });

  it('пересказ своими словами не проходит даже как fuzzy', () => {
    expect(verifyQuote('записи накапливаются и я их не открываю', turns, 'Спикер 1').status).toBe('not_found');
  });

  it('обрезанное слово на краю цитаты — не дословно (нашёл бенчмарк)', () => {
    expect(verifyQuote('записи копятся и я их просто не смот', turns, 'Спикер 1').status).not.toBe('exact');
    expect(verifyQuote('иси копятся и я их просто не смотрю', turns, 'Спикер 1').status).not.toBe('exact');
  });

  it('слишком короткая цитата не проверяема', () => {
    expect(verifyQuote('ну да', turns, 'Спикер 1').status).toBe('not_found');
  });
});

describe('chunk', () => {
  const turns: Turn[] = Array.from({ length: 10 }, (_, i) => ({ index: i, speaker: `Спикер ${(i % 2) + 1}`, start: i, text: 'x'.repeat(100) }));

  it('режет по репликам с перекрытием и покрывает всё', () => {
    const chunks = chunkTurns(turns, 350, 1);
    expect(chunks[0]!.map((t) => t.index)).toEqual([0, 1, 2]);
    expect(chunks[1]![0]!.index).toBe(2);
    expect(chunks.at(-1)!.at(-1)!.index).toBe(9);
  });

  it('длинная реплика не зацикливает', () => {
    const big: Turn[] = [{ ...turns[0]!, text: 'x'.repeat(1000) }, turns[1]!];
    expect(chunkTurns(big, 100, 2)).toHaveLength(2);
  });
});

describe('countVerdict', () => {
  const o = (...ids: string[]) => ids.map((interviewId) => ({ interviewId }));

  it('считает разные интервью, а не цитаты', () => {
    expect(countVerdict('mixed', o('a', 'a', 'b'), o('c'), 5)).toEqual({ forN: 2, againstN: 1, total: 5, mismatch: false });
  });
  it('«подтверждается» — за больше половины интервью и минимум вдвое больше, чем против', () => {
    expect(countVerdict('supported', o('a', 'b', 'c'), o('d'), 5).mismatch).toBe(false);
    expect(countVerdict('supported', o('a', 'b', 'c', 'd'), o('d', 'e'), 5).mismatch).toBe(false);
    expect(countVerdict('supported', o('a', 'b', 'c'), o('d', 'e'), 5).mismatch).toBe(true);
    expect(countVerdict('supported', o('a', 'b'), [], 5).mismatch).toBe(true);
    expect(countVerdict('supported', o('a'), o('b', 'c'), 5).mismatch).toBe(true);
  });
  it('«опровергается» и «неоднозначно» сверяются со счётом', () => {
    expect(countVerdict('refuted', [], o('a', 'b', 'c'), 5).mismatch).toBe(false);
    expect(countVerdict('refuted', o('a', 'b'), o('c', 'd', 'e'), 5).mismatch).toBe(true);
    expect(countVerdict('mixed', o('a'), o('b'), 5).mismatch).toBe(false);
    expect(countVerdict('mixed', o('a', 'b'), [], 5).mismatch).toBe(true);
  });
  it('односторонних цитат ровно из половины интервью недостаточно для подтверждения', () => {
    expect(countVerdict('no_data', o('a'), [], 5).mismatch).toBe(false);
    expect(countVerdict('no_data', o('a', 'b'), [], 4).mismatch).toBe(false);
    expect(countVerdict('no_data', o('a', 'b', 'c'), [], 5).mismatch).toBe(true);
  });
  it('проверяет mixed даже при явном перевесе одной стороны', () => {
    expect(countVerdict('mixed', o('a', 'b', 'c'), o('d'), 5).mismatch).toBe(true);
    expect(countVerdict('mixed', o('a', 'b', 'c'), o('d', 'e'), 5).mismatch).toBe(false);
  });
});

describe('byCode', () => {
  it('десятая гипотеза идёт после второй', () => {
    expect(['H10', 'H2', 'H1'].map((code) => ({ code })).sort(byCode).map((h) => h.code)).toEqual(['H1', 'H2', 'H10']);
  });
});

describe('stripRefs', () => {
  it('убирает внутренние id наблюдений из текста модели', () => {
    expect(stripRefs('решают подряд (o5, o73, o38), и просят (o83). Исключения: И3 (o53).')).toBe('решают подряд, и просят. Исключения: И3.');
  });
  it('ловит id с кириллической «о»', () => {
    expect(stripRefs('живой соперник бодрит (о30, о41, о78), И3 готов')).toBe('живой соперник бодрит, И3 готов');
  });
  it('не трогает обычные скобки', () => {
    expect(stripRefs('родители (мама) платят (до 250 руб.)')).toBe('родители (мама) платят (до 250 руб.)');
  });
});

describe('unquotedMentions', () => {
  it('находит интервью, упомянутые в обосновании без цитат', () => {
    expect(unquotedMentions('И1, И2 и И5 называют маму. И4 готов платить сам, И2 тоже.', [1, 2, 5])).toEqual([4]);
  });
  it('не путает И10 с И1 и не ловит «И» внутри слова', () => {
    expect(unquotedMentions('У И10 так. ВИ3 — не ссылка.', [1])).toEqual([10]);
  });
});

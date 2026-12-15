import assert from 'node:assert/strict';
import test from 'node:test';
import { bothSides, quoteWithSource, reportMarkdown } from '../app/utils/format.ts';

const interview = { n: 1, title: null, filename: 'personal-file.txt' };
const quote = { interview, speaker: 'Спикер 2', timecode: 65, quote: 'Занимаюсь вечером.' };

test('цитата для копирования содержит номер интервью, время и говорящего', () => {
  assert.equal(quoteWithSource(quote), '«Занимаюсь вечером.» — И1 · 1:05 · Спикер 2');
  assert.equal(quoteWithSource({ ...quote, timecode: null }), '«Занимаюсь вечером.» — И1 · Спикер 2');
});

test('интервью с обеими позициями указано один раз', () => {
  assert.equal(bothSides({ support: [quote, quote], refute: [quote] }), 'И1');
});

test('в экспорте спорная фраза отделена от аргументов, личные имена файлов и исключённые цитаты не попадают в текст', () => {
  const md = reportMarkdown({
    createdAt: '2026-12-10', model: 'test', study: { title: 'Пилот' },
    steps: [{ interview }], hypotheses: [], themes: [], unthemed: [quote],
    review: [{ ...quote, quote: 'Не хочу платить.', modelQuote: 'Хочу платить.' }],
    excluded: [{ ...quote, quote: 'Исключённая фраза' }],
    stats: { exact: 2, fuzzy: 1, rejected: 0 },
  });
  assert.match(md, /Дословных совпадений — 2 \(из них исключено вручную — 1\), на проверку — 1, отброшено — 0/);
  assert.match(md, /> «Занимаюсь вечером.» — И1 · 1:05 · Спикер 2/);
  assert.match(md, /## На проверку[\s\S]*Не хочу платить/);
  assert.doesNotMatch(md, /Хочу платить|Исключённая фраза|personal-file/);
});

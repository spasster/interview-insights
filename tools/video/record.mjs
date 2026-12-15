// Запись видео-питча: Playwright ведёт настоящий стенд по сценарию, кадры снимаются из браузера,
// ffmpeg склеивает их с озвучкой. Тайминги — секунды в файле озвучки.
//
//   node tools/video/record.mjs --preview   быстрый прогон: скриншот после каждого шага, без видео
//   node tools/video/record.mjs             запись в реальном времени + сборка mp4
//
// Переменные: PW (путь к playwright-core), AUDIO, OUT, WORK, STUDY, RUN.
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const { chromium } = await import(process.env.PW ?? 'playwright-core');
const PREVIEW = process.argv.includes('--preview');
const BASE = process.env.BASE ?? 'http://localhost:3000';
const STUDY = process.env.STUDY ?? 'cmxodmt0u000001p5nvgiw5wa';
const RUN = process.env.RUN ?? 'cmxodmt2n000b01p5vwr5agof';
const AUDIO = process.env.AUDIO ?? path.join(process.env.HOME, 'Desktop/voice_final.m4a');
const OUT = process.env.OUT ?? path.join(process.env.HOME, 'Desktop/interview-insights-pitch.mp4');
const WORK = process.env.WORK ?? path.join(HERE, '.work');
const LEAD = 0.5; // видео начинается за полсекунды до голоса
const END = 233.3; // конец видео по шкале озвучки: финальная карточка держится после голоса
const W = 1280, H = 720, DSF = 1.5; // кадр 1920×1080

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const now = () => Date.now() / 1000;

// ---------- состояние стенда: исключённых цитат быть не должно
async function restoreExcluded() {
  const run = await (await fetch(`${BASE}/api/runs/${RUN}`)).json();
  for (const o of run.excluded ?? []) {
    await fetch(`${BASE}/api/runs/${RUN}/observations/${o.id}`, { method: 'PATCH', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ excluded: false }) });
  }
  return (run.excluded ?? []).length;
}
console.log('возвращено исключённых цитат до записи:', await restoreExcluded());

// ---------- пустое исследование для живой загрузки: тот же бриф, файлы из demo/
const src = await (await fetch(`${BASE}/api/studies/${STUDY}`)).json();
const fresh = await (await fetch(`${BASE}/api/studies`, { method: 'POST', headers: { 'content-type': 'application/json' },
  body: JSON.stringify({ title: src.title, goal: src.goal, hypotheses: src.hypotheses.map((h) => h.text) }) })).json();
const FRESH = fresh.id;
const dropFresh = () => fetch(`${BASE}/api/studies/${FRESH}`, { method: 'DELETE' }).then((r) => r.status);
const DEMO_DIR = path.join(HERE, '../../demo/disco-ege/interviews');
fs.mkdirSync(path.join(WORK, 'upload'), { recursive: true });
const UPLOADS = fs.readdirSync(DEMO_DIR).filter((f) => f.endsWith('.txt')).sort().map((f, i) => {
  const to = path.join(WORK, 'upload', `interview-0${i + 1}.txt`);
  fs.copyFileSync(path.join(DEMO_DIR, f), to);
  return to;
});

// ---------- браузер
const browser = await chromium.launch({
  headless: PREVIEW,
  args: ['--disable-backgrounding-occluded-windows', '--disable-renderer-backgrounding', '--disable-background-timer-throttling', '--hide-scrollbars', `--window-size=${W},${H + 90}`, '--window-position=40,40'],
});
const ctx = await browser.newContext({ viewport: { width: W, height: H }, deviceScaleFactor: DSF, colorScheme: process.env.THEME ?? 'dark', locale: 'ru-RU', acceptDownloads: true });
await ctx.addInitScript((id) => localStorage.setItem('my-studies', JSON.stringify([id])), FRESH);
const page = await ctx.newPage();
await page.goto(BASE + '/');
await page.waitForSelector('ul.lst a.item');
await page.addScriptTag({ path: path.join(HERE, 'overlay.js') });
await page.evaluate(() => document.fonts.ready);

const vx = (fn, ...args) => page.evaluate(([f, a]) => window.__vx[f](...a), [fn, args]);
const L = (sel, opts) => page.locator(sel, opts).first();

// ---------- мышь
let mouse = { x: W * 0.62, y: H * 0.55 };
const ease = (p) => (p < 0.5 ? 4 * p * p * p : 1 - Math.pow(-2 * p + 2, 3) / 2);
async function moveTo(x, y, ms = 700) {
  const from = { ...mouse }, t0 = Date.now(), steps = Math.max(2, Math.round(ms / 16));
  for (let i = 1; i <= steps; i++) {
    const p = ease(i / steps);
    await page.mouse.move(from.x + (x - from.x) * p, from.y + (y - from.y) * p);
    const left = t0 + (ms * i) / steps - Date.now();
    if (left > 0) await sleep(left);
  }
  mouse = { x, y };
}
async function point(loc, { fx = 0.5, fy = 0.5 } = {}) {
  const b = await loc.boundingBox();
  if (!b) throw new Error('нет элемента для курсора');
  return { x: b.x + b.width * fx, y: b.y + b.height * fy };
}
async function hover(loc, ms = 700, o) { const p = await point(loc, o); await moveTo(p.x, p.y, ms); }
async function click(loc, ms = 700, o) {
  await hover(loc, ms, o);
  await sleep(110);
  await page.mouse.down(); await sleep(90); await page.mouse.up();
}

// ---------- эффекты
async function spot(...locs) {
  await page.evaluate(() => document.querySelectorAll('[data-vx-spot]').forEach((e) => e.removeAttribute('data-vx-spot')));
  for (const l of locs) await l.evaluateAll((els) => els.forEach((e) => e.setAttribute('data-vx-spot', '')));
}
const unspot = () => spot();
async function zoom(loc, scale = 1, ms = 900, ax = 0.5, ay = 0.5, wait = true) {
  const rect = loc ? await loc.boundingBox() : null;
  await vx('zoom', rect, scale, ms, ax, ay);
  if (wait) await sleep(ms + 60);
}
async function scrollTo(loc, at = 0.3, ms = 800, wait = true) {
  await loc.evaluate((el, [a, m]) => window.__vx.scroll(el, a, m), [at, ms]);
  if (wait) await sleep(ms + 60);
}
const cap = (label, text) => vx('cap', label, text);
const card = (html, scrim) => vx('card', html, scrim);
const reveal = (n) => vx('reveal', n);
async function mark(loc, from, to, ms) {
  const r = await loc.evaluate((el, [f, t, m]) => window.__vx.mark(el, f, t, m), [from, to, ms]);
  if (r !== 'ok') console.log('  ! маркер:', r);
}
const unmark = () => vx('unmark');

// ---------- сценарий
const cues = [];
const at = (t, name, fn) => cues.push({ t, name, fn });
const iv = (n) => L(`li.iv >> nth=${n - 1}`);
const block = (title) => L('.content > .block', { has: page.locator('h2', { hasText: title }) });
const det = (code) => L(`#hyp-${code} + tr.h-det`);
const cell = (code, n) => L(`button[aria-label^="${code}, интервью ${n}"]`);
const quote = (code, text) => det(code).locator('.quote', { hasText: text }).first();
const park = (ms = 600) => moveTo(W * 0.93, H * 0.8, ms); // убрать курсор с того, на что смотрит зритель
/** Приближение, при котором левый край рабочей области (после сайдбара) встаёт на левый край кадра */
async function zoomL(loc, scale, ms = 900, ay = 0.45, wait = true) {
  const b = await loc.boundingBox();
  const z = await page.evaluate(() => { const m = new DOMMatrix(getComputedStyle(document.getElementById('__nuxt')).transform); return { s: m.a, x: m.e }; });
  const cx = (b.x + b.width / 2 - z.x) / z.s; // центр элемента без приближения
  await zoom(loc, scale, ms, ((cx - 232) * scale) / W, ay, wait);
}
let exported = { name: 'report.md', text: '' };

const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;');
const INTRO = `
  <div class="lb">Тестовое задание · МТС Банк</div>
  <h1>Interview Insights</h1>
  <p class="sub">Разбор пользовательских интервью: гипотезы, темы и цитаты. Каждая цитата сверена с расшифровкой.</p>
  <div class="by"><span data-r="1">Данила Нелин</span><span data-r="2"> · учусь на DevSecOps, фулстек-разработка</span>
    <div data-r="3">Стажёр AI-технолог · команда продуктового дизайна</div></div>`;
const STORY = `
  <div class="lb">Откуда идея</div>
  <h2>Идея выросла из моей боли</h2>
  <ol>
    <li data-r="1"><span class="n">01</span><span>Disco, мой стартап: подготовка к ЕГЭ в формате баттлов</span></li>
    <li data-r="2"><span class="n">02</span><span>Осенью 2026 прошли два акселератора<small>МТУСИ.Бизнес и Центральный ускоритель (ЦУ)</small></span></li>
    <li data-r="3"><span class="n">03</span><span>В обоих дошли до кастдева<small data-r="4">около десяти интервью провели сами</small></span></li>
  </ol>`;
const RULES = `
  <div class="lb">Вебинар ЦУ · кастдев с нейросетями</div>
  <h2>Три правила разбора интервью</h2>
  <ol>
    <li data-r="1"><span class="n">01</span><span>Модель дописывает инсайты, которых не было, и льстит идее</span></li>
    <li data-r="2"><span class="n">02</span><span>К каждому выводу нужна цитата из расшифровки<small>и проверять её надо руками</small></span></li>
    <li data-r="3"><span class="n">03</span><span>Личные данные респондентов нельзя грузить в открытые сервисы</span></li>
  </ol>`;
const MANUAL = `
  <div class="lb">Как я разбирал</div>
  <h2>Руками, по каждому интервью</h2>
  <ol>
    <li data-r="1"><span class="n">01</span><span>Открыть расшифровку</span></li>
    <li data-r="2"><span class="n">02</span><span>Найти реплики под каждый вывод</span></li>
    <li data-r="3"><span class="n">×10</span><span>И так около десяти раз</span></li>
  </ol>
  <p class="note" data-r="4">У исследователей в продуктовом дизайне так каждое исследование</p>`;
const CHATGPT = `
  <div class="lb">Почему не ChatGPT</div>
  <h2>Просто вставить всё в чат не выйдет</h2>
  <ol>
    <li data-r="1"><span class="n">—</span><span>Туда нельзя личные данные</span></li>
    <li data-r="2"><span class="n">—</span><span>Каждую цитату всё равно придётся проверять руками</span></li>
  </ol>`;
const PRODUCT = `
  <div class="lb">Что я сделал</div>
  <h1 data-r="0">Interview Insights</h1>
  <p class="sub" data-r="1">Три правила стали частью сервиса</p>
  <ol>
    <li data-r="2"><span class="n">01</span><span>Каждую цитату код сверяет с расшифровкой</span></li>
    <li data-r="3"><span class="n">02</span><span>Любая цитата открывается в исходном разговоре</span></li>
    <li data-r="4"><span class="n">03</span><span>Имена и телефоны скрываются до отправки в модель</span></li>
  </ol>`;
const CONFIG = `
  <div class="lb">Внутри банка</div>
  <h2>Свой сервер, любая модель</h2>
<pre><span class="ln" data-r="1"><span class="k">$</span> docker compose up -d             <span class="c"># сервис на своём сервере</span></span><span class="ln" data-r="2">&nbsp;</span><span class="ln" data-r="2"><span class="c"># .env: модель меняется одной строкой</span></span><span class="ln" data-r="3"><span class="k">LLM_PROVIDER</span>=anthropic            <span class="c"># Claude по API, как в этом демо</span></span><span class="ln" data-r="4"><span class="k">LLM_PROVIDER</span>=ollama               <span class="c"># локальная Qwen</span></span><span class="ln" data-r="5"><span class="k">LLM_PROVIDER</span>=openai-compatible    <span class="c"># любая модель с таким API</span></span></pre>
  <p class="note" data-r="6">Например, модель, развёрнутая внутри банка<small>Тогда расшифровки не уходят наружу</small></p>`;
const QWEN = `
  <div class="lb">Локальная модель · Qwen 3.5 9B</div>
  <h2>Сервис работает и с локальной моделью</h2>
  <div class="big" data-r="1">19 <span>из 32 цитат</span></div>
  <p class="sub" data-r="2">нет в тексте интервью: модель их выдумала или склеила</p>
  <ol><li data-r="3"><span class="n">→</span><span>Сервис отбросил все 19</span></li></ol>`;
const PILOT = `
  <div class="lb">Предложение команде</div>
  <h2>Проверим на одном вашем прошлом исследовании</h2>
  <p class="sub">На обезличенных данных</p>`;
const OUTRO = `
  <div class="lb">Спасибо</div>
  <h1>Interview Insights</h1>
  <div class="by">Данила Нелин · tg @spaster</div>`;

// 0:00 Кто я
at(1.1, 'имя', () => reveal(1));
at(2.4, 'учёба', () => reveal(2));
at(6.3, 'тестовое', () => reveal(3));

// 0:11 Откуда идея (карточки; продукт появляется позже)
at(11.3, 'откуда идея', async () => { await card(STORY); await vx('go', `/studies/${FRESH}`); });
at(15.3, 'disco', () => reveal(1));
at(21.1, 'акселераторы', () => reveal(2));
at(26.6, 'кастдев', () => reveal(3));
at(29.6, 'десять интервью', () => reveal(4));
at(34.9, 'три правила', () => card(RULES));
at(40.6, 'правило 1', () => reveal(1));
at(45.5, 'правило 2', () => reveal(2));
at(50.9, 'правило 3', () => reveal(3));
at(54.5, 'руками', () => card(MANUAL));
at(56.7, 'открыть', () => reveal(1));
at(58.6, 'найти', () => reveal(2));
at(60.2, 'десять раз', () => reveal(3));
at(62.8, 'у исследователей', () => reveal(4));
at(67.0, 'chatgpt', () => card(CHATGPT));
at(70.4, 'chatgpt 1', () => reveal(1));
at(72.0, 'chatgpt 2', () => reveal(2));
at(76.2, 'продукт', () => card(PRODUCT));
at(77.4, 'название', () => reveal(0));
at(79.7, 'часть сервиса', () => reveal(1));
at(80.2, 'п1', () => reveal(2));
at(80.8, 'п2', () => reveal(3));
at(81.4, 'п3', () => reveal(4));

// 1:23 Загрузка вживую: файлы проверяются и маскируются сразу
at(83.2, 'пустое исследование', async () => { await card(null); await vx('tag', true); await hover(L('label.zone'), 900); });
at(84.3, 'загрузка', async () => {
  const fc = page.waitForEvent('filechooser');
  await click(L('label.zone'), 120);
  await (await fc).setFiles(UPLOADS);
  await page.waitForSelector('li.iv >> nth=4');
});
at(85.4, 'гипотезы', async () => { await spot(block('Гипотезы')); await park(500); });
at(86.4, 'маскировка', async () => {
  await unspot();
  await scrollTo(iv(1), 0.3, 600);
  await zoomL(iv(1), 1.3, 900, 0.42);
});
at(88.5, 'скрыто', async () => {
  await spot(iv(1)); await mark(iv(1).locator('p.mono'), 'скрыто:', '1 школа', 1300);
  await cap('При загрузке', 'Имена, телефоны и почта скрыты до отправки в модель');
});
at(90.3, '[ИМЯ]', () => mark(iv(1).locator('.sample'), '[ИМЯ]', '[ИМЯ]', 400));
at(92.3, 'маскировка off', async () => { await cap(null); await unspot(); await zoom(null, 1, 600, 0.5, 0.5, false); });

// 1:33 Свой сервер, любая модель
at(92.9, 'конфиг', async () => { await card(CONFIG); await reveal(1); await sleep(600); await unmark(); });
at(94.8, '.env', () => reveal(2));
at(98.0, 'claude', () => reveal(3));
at(99.4, 'qwen', () => reveal(4));
at(101.4, 'openai', () => reveal(5));
at(105.6, 'в банке', () => reveal(6));
at(108.5, 'конфиг off', () => card(null));

// 1:49 Демо-данные и готовый отчёт
at(109.2, 'пять интервью', async () => {
  await cap('Демо-данные', '5 синтетических интервью: школьники и родители');
  await scrollTo(block('Расшифровки'), 0.06, 900);
  await hover(iv(2).locator('.ttl'), 700); await hover(iv(4).locator('.ttl'), 900);
});
at(112.6, 'к отчёту', async () => {
  await cap(null);
  await vx('wipe', true); await sleep(320);
  await vx('go', `/runs/${RUN}`);
  await page.waitForSelector('#hyp-H1');
  await park(10);
  await vx('wipe', false);
});
at(113.6, 'отчёт', () => cap('Разбор этих интервью', 'Запущен заранее, отчёт сохранён'));

// 1:55 Разбор
at(114.9, 'шаги', async () => {
  await scrollTo(L('details.steps-d'), 0.62, 600);
  await click(L('details.steps-d summary'), 400, { fx: 0.12 });
  await cap(null);
  await scrollTo(L('details.steps-d'), 0.06, 500, false);
});
at(116.7, 'по интервью', async () => { await spot(page.locator('details.steps-d ol.steps li:nth-child(-n+5)')); await zoomL(L('details.steps-d'), 1.3, 700, 0.5, false); await park(500); });
at(118.5, 'темы', () => spot(L('details.steps-d ol.steps li:nth-child(6)')));
at(119.35, 'гипотезы', () => spot(L('details.steps-d ol.steps li:nth-child(7)')));
at(120.8, 'три минуты', async () => { await spot(L('details.steps-d p.meta')); await cap('Разбор в фоне', '5 интервью: <b>3 минуты</b> и <b>$2,53</b>'); });
at(122.7, 'наверх', async () => { await unspot(); await cap(null); await zoom(null, 1, 450, 0.5, 0.5, false); await scrollTo(L('#s-sum'), 0.02, 500); });
at(123.5, '108', async () => {
  const f = L('.facts span:has(b)');
  await zoomL(f, 1.6, 800, 0.4);
  await spot(f);
});
at(125.5, 'все 108', () => cap('Проверка кодом', '<b>108 из 108</b> цитат есть в расшифровках дословно'));
at(128.5, '108 off', async () => { await cap(null); await unspot(); await zoom(null, 1, 600); });

// 2:09 Гипотеза H5
at(129.3, 'таблица', async () => { await scrollTo(L('#hyp-H1'), 0.2, 600); });
at(130.2, 'легенда', async () => { await spot(page.locator('.legend > span')); await zoomL(L('.legend'), 1.3, 700, 0.62, false); await cap('Как читать таблицу', 'Строка — гипотеза, ячейка — одно интервью'); });
at(133.0, 'H5', async () => { await cap(null); await spot(L('#hyp-H5')); await zoomL(L('#hyp-H5'), 1.3, 700, 0.4); await hover(L('#hyp-H5 td.txt'), 600, { fx: 0.85 }); });
at(135.4, 'раскрыть H5', async () => {
  await click(L('#hyp-H5 td.txt'), 120, { fx: 0.85 }); await sleep(250);
  await scrollTo(L('#hyp-H5'), 0.08, 600);
  await zoomL(L('#hyp-H5'), 1.3, 600, 0.13);
  await park(500);
});
at(140.6, 'неоднозначно', () => spot(L('#hyp-H5 td.v .badge')));
at(143.2, 'почему', async () => {
  await spot(det('H5').locator('p.why'));
  await mark(det('H5').locator('p.why'), 'Реального опыта рейтинга', 'никто не описал', 2300);
});
at(146.5, 'И2', async () => {
  await unspot(); await unmark();
  await click(cell('H5', 2), 600); await sleep(300);
  await park(500);
});
at(148.2, 'цитата топ', async () => {
  await spot(quote('H5', 'Ну если я в топе'));
  await zoomL(det('H5').locator('.cols'), 1.3, 800, 0.5, false);
});
at(149.3, 'маркер топ', () => mark(quote('H5', 'Ну если я в топе').locator('.qt'), 'Ну если', 'не очень.', 2300));
at(152.3, 'к темам', async () => {
  await unspot(); await unmark(); await zoom(null, 1, 450);
  await click(L('nav.tabs a[href="#s-themes"]'), 400); await park(600); await sleep(250);
});
at(154.6, 'тема 01', async () => { await spot(L('tr.th-row')); await zoomL(L('tr.th-row'), 1.3, 700, 0.28, false); });
at(155.9, 'пока наверху', () => cap('Тема 01 · 5 из 5 интервью', 'Рейтинг заводит, пока ты наверху'));

// 2:38 Гипотеза H2
at(157.5, 'к сводке', async () => {
  await cap(null); await unspot(); await zoom(null, 1, 400);
  await click(L('nav.tabs a[href="#s-sum"]'), 350); await sleep(450);
  await L('#hyp-H5 td.txt').evaluate((e) => e.click()); // свернуть H5 без лишнего движения курсора
  await scrollTo(L('#hyp-H1'), 0.2, 400, false);
});
at(159.5, 'H2', async () => { await spot(L('#hyp-H2')); await zoomL(L('#hyp-H2'), 1.3, 700, 0.35, false); await hover(cell('H2', 5), 800); });
at(162.3, 'И5', async () => {
  await click(cell('H2', 5), 120); await sleep(300);
  await unspot();
  await scrollTo(L('#hyp-H2'), 0.08, 500);
  await zoomL(L('#hyp-H2'), 1.3, 500, 0.13, false);
  await park(500);
});
at(164.5, 'цитата за', async () => {
  await spot(quote('H2', 'Мы созванивались'));
  await zoomL(det('H2').locator('.cols'), 1.3, 700, 0.5, false);
});
at(165.6, 'маркер за', () => mark(quote('H2', 'Мы созванивались').locator('.qt'), 'Мы созванивались', 'было весело.', 3400));
at(169.7, 'открыть расшифровку', async () => {
  await unspot(); await unmark(); await zoom(null, 1, 450);
  await click(quote('H2', 'Мы созванивались').locator('button.q'), 450);
  await page.waitForSelector('.pane .turn.hit');
  await sleep(700);
});
at(172.0, 'реплика', async () => {
  const t = L('.pane .turn.hit');
  await scrollTo(t, 0.3, 400);
  await zoom(t, 1.65, 900, 0.5, 0.5, false);
  await spot(t);
  await park(500);
});
at(173.6, 'подруга', () => mark(L('.pane .turn.hit p'), 'А потом', 'по химии', 3600));
at(178.1, 'очень плохо', () => mark(L('.pane .turn.hit p'), 'И мне стало так', 'очень плохо.', 1300));
at(180.8, 'против', () => cap('В расшифровке', 'Конец реплики меняет смысл: это аргумент <b>против</b>'));
at(182.4, 'к кнопке', async () => {
  await cap(null); await unspot();
  await zoom(L('.pane .pane-info'), 1.5, 650, 0.6, 0.4, false);
  await unmark();
  await sleep(500);
  await hover(L('.pane .adjust button'), 450);
});
at(183.9, 'исключить', async () => {
  await click(L('.pane .adjust button'), 60);
  await page.waitForSelector('button[aria-label="H2, интервью 5, против"]');
  await sleep(750);
  await zoom(null, 1, 400);
  await L('.pane .pane-bar > button.icon').evaluate((e) => e.click()); // закрыть расшифровку: таблица снова во всю ширину
  await park(300);
});
at(185.9, 'клетка', async () => {
  await spot(cell('H2', 5));
  await zoomL(L('#hyp-H2'), 1.25, 700, 0.25, false);
});
at(187.6, 'счёт', async () => { await spot(L('#hyp-H2 td.v'), det('H2').locator('.count')); await cap('Счёт после проверки', 'За: 3 из 5 → <b>2 из 5</b>'); });
at(189.9, 'вывод модели', async () => { await spot(det('H2').locator('p.why')); await cap('Кто что проверяет', 'Код: цитата есть дословно. Человек: что она значит'); });
at(192.8, 'H2 off', async () => { await unspot(); await cap(null); await zoom(null, 1, 500); });

// 3:13 Экспорт
at(193.4, 'экспорт', async () => {
  const dl = page.waitForEvent('download');
  await click(L('button.btn.primary', { hasText: 'Экспорт' }), 600);
  const d = await dl;
  exported = { name: d.suggestedFilename(), text: fs.readFileSync(await d.path(), 'utf8') };
  // кусок файла с гипотезой H2: заголовок, счёт и цитаты с таймкодами
  const all = exported.text.split('\n');
  const from = all.findIndex((l) => l.startsWith('### H2'));
  const sec = all.slice(from, all.findIndex((l, i) => i > from && l.startsWith('### '))).filter((l) => l.trim());
  const qs = (after) => { const i = sec.findIndex((l) => l.trim() === after); return i < 0 ? [] : sec.slice(i + 1).filter((l, k, a) => a.slice(0, k + 1).every((x) => x.startsWith('>'))); };
  const lines = [sec[0], sec.find((l) => /^За — \d/.test(l)), 'За:', ...qs('За:').slice(0, 2), 'Против:', ...qs('Против:').slice(0, 2)].filter(Boolean);
  await card(`<div class="lb">Скачан файл</div><h2>${esc(exported.name)}</h2><pre class="md">${lines.map((l) => `<span class="ln">${l.startsWith('#') ? `<span class="k">${esc(l)}</span>` : l.startsWith('>') ? esc(l) : `<span class="c">${esc(l)}</span>`}</span>`).join('')}</pre>`);
});
at(197.6, 'свернуть H2', () => L('#hyp-H2 td.txt').evaluate((e) => e.click()));
at(199.9, 'экспорт off', async () => { await card(null); await scrollTo(L('#hyp-H1'), 0.22, 300, false); await park(300); });

// 3:21 Что получит команда
at(202.3, 'все гипотезы', async () => {
  await spot(L('table:has(#hyp-H1)'));
  await cap('Что получит команда', 'Ответ по каждой гипотезе сразу по всем интервью');
});
at(205.3, 'любая цитата', async () => {
  await unspot();
  await cap('Что получит команда', 'Любая цитата открывается в расшифровке');
  await click(cell('H3', 2), 450); await sleep(250);
  await click(det('H3').locator('button.q').first(), 450);
  await page.waitForSelector('.pane .turn.hit');
});
at(209.0, 'без цитат', async () => {
  await L('.pane .pane-bar > button.icon').evaluate((e) => e.click());
  await cap('Что получит команда', 'Модель сослалась на интервью без цитат: сервис ставит пометку ≠');
  await sleep(200);
  await spot(L('#hyp-H3 td.v'));
  await zoomL(L('#hyp-H3'), 1.3, 700, 0.3, false);
  await park(500);
});
at(211.5, 'qwen', async () => { await card(QWEN); await sleep(500); await cap(null); await unspot(); await zoom(null, 1, 10, 0.5, 0.5, false); await vx('tag', false); });
at(217.0, '19 из 32', () => reveal(1));
at(219.0, 'нет в тексте', () => reveal(2));
at(221.0, 'отбросил', () => reveal(3));
at(223.2, 'пилот', () => card(PILOT));
at(227.9, 'спасибо', () => card(OUTRO));

cues.sort((a, b) => a.t - b.t);

// ---------- запуск
fs.rmSync(path.join(WORK, PREVIEW ? 'preview' : 'frames'), { recursive: true, force: true });
fs.mkdirSync(path.join(WORK, PREVIEW ? 'preview' : 'frames'), { recursive: true });
await card(INTRO, 0.97);
await sleep(700);

const frames = [];
let cdp, T0;
if (!PREVIEW) {
  await page.bringToFront();
  cdp = await ctx.newCDPSession(page);
  let n = 0, pending = [];
  cdp.on('Page.screencastFrame', (f) => {
    const file = path.join(WORK, 'frames', String(++n).padStart(6, '0') + '.png');
    frames.push({ ts: f.metadata.timestamp, file });
    pending.push(fs.promises.writeFile(file, Buffer.from(f.data, 'base64')));
    cdp.send('Page.screencastFrameAck', { sessionId: f.sessionId }).catch(() => {});
  });
  await cdp.send('Page.startScreencast', { format: 'png', everyNthFrame: 1 });
  // первый кадр приходит сразу; чуть шевелим страницу, чтобы он точно был
  await page.evaluate(() => { document.body.style.outline = '0px solid transparent'; });
  await sleep(600);
  T0 = now() + 0.3 - LEAD; // момент «0 секунд озвучки» на часах
  frames.flush = () => Promise.all(pending);
}

try {
  let i = 0;
  for (const c of cues) {
    if (!PREVIEW) {
      const wait = T0 + c.t - now();
      if (wait > 0) await sleep(wait * 1000);
      else if (wait < -0.25) console.log(`  ! опоздание ${(-wait).toFixed(2)} с: ${c.name} (${c.t})`);
    }
    await c.fn();
    if (PREVIEW) {
      await sleep(1500);
      const f = path.join(WORK, 'preview', `${String(++i).padStart(2, '0')}-${c.t.toFixed(1)}-${c.name.replace(/[^\p{L}\p{N}]+/gu, '_')}.jpg`);
      await page.screenshot({ path: f, type: 'jpeg', quality: 80, scale: 'css' });
    }
  }
  if (!PREVIEW) {
    await sleep(Math.max(0, T0 + END - now()) * 1000 + 300);
    await cdp.send('Page.stopScreencast');
    await frames.flush();
  }
} finally {
  await browser.close().catch(() => {});
  console.log('возвращено исключённых цитат после записи:', await restoreExcluded());
  console.log('временное исследование удалено:', await dropFresh());
}

if (PREVIEW) { console.log('скриншоты:', path.join(WORK, 'preview')); process.exit(0); }

// ---------- сборка: кадры по их настоящему времени + озвучка
const start = T0 - LEAD, stop = T0 + END;
const before = frames.filter((f) => f.ts <= start);
const inside = frames.filter((f) => f.ts > start && f.ts < stop);
const seq = [...(before.length ? [{ ...before.at(-1), ts: start }] : []), ...inside];
let list = '';
seq.forEach((f, k) => { const d = (k + 1 < seq.length ? seq[k + 1].ts : stop) - f.ts; list += `file '${f.file}'\nduration ${Math.max(d, 0.001).toFixed(4)}\n`; });
list += `file '${seq.at(-1).file}'\n`;
fs.writeFileSync(path.join(WORK, 'frames.txt'), list);
const total = stop - start;
console.log(`кадров: ${seq.length}, длительность ${total.toFixed(1)} с, в среднем ${(seq.length / total).toFixed(1)} к/с`);
execFileSync('ffmpeg', ['-v', 'error', '-y', '-f', 'concat', '-safe', '0', '-i', path.join(WORK, 'frames.txt'), '-itsoffset', String(LEAD), '-i', AUDIO,
  '-vf', `fps=30,scale=1920:1080:flags=lanczos,fade=t=out:st=${(total - 0.9).toFixed(2)}:d=0.8,format=yuv420p`, '-af', `afade=t=out:st=229.2:d=0.5,apad`,
  '-c:v', 'libx264', '-preset', 'slow', '-crf', '17', '-c:a', 'aac', '-b:a', '192k', '-t', total.toFixed(2), '-movflags', '+faststart', OUT], { stdio: 'inherit' });
console.log('готово:', OUT);

// Слой эффектов поверх приложения: курсор, подсветка, приближение, подписи, карточки.
// Вставляется в страницу скриптом записи (record.mjs). В само приложение не входит.
(() => {
  if (window.__vx) return;
  const W = () => window.innerWidth, H = () => window.innerHeight;

  const style = document.createElement('style');
  style.textContent = `
  #vx, #vx * { box-sizing: border-box; }
  #vx { position: fixed; inset: 0; z-index: 2147483000; pointer-events: none; font-family: var(--sans); color: var(--vx-ink);
    --vx-bg: #fcfbf8; --vx-ink: #1b1a17; --vx-ink2: #5d5a52; --vx-line: #d3cec2; --vx-line2: #e6e2d9; --vx-acc: #b8502b; --vx-dim: rgba(27, 26, 23, .5);
    --vx-plate: #1b1a17; --vx-plate-ink: #fcfbf8; --vx-plate-lb: #e9a585; --vx-plate-b: #f3d892;
    --vx-code: #1b1a17; --vx-code-ink: #fcfbf8; --vx-code-c: #a8a294; --vx-code-k: #e9a585; --vx-code-line: transparent; --vx-mark: rgba(184, 80, 43, .3);
    --vx-cur: #1b1a17; --vx-cur-line: #fff; }
  @media (prefers-color-scheme: dark) { #vx {
    --vx-bg: #181715; --vx-ink: #edeae3; --vx-ink2: #aaa59a; --vx-line: #403d37; --vx-line2: #2d2b27; --vx-acc: #e48a62; --vx-dim: rgba(0, 0, 0, .64);
    --vx-plate: #edeae3; --vx-plate-ink: #181715; --vx-plate-lb: #a8431f; --vx-plate-b: #a8431f;
    --vx-code: #0e0d0c; --vx-code-ink: #edeae3; --vx-code-c: #9a958a; --vx-code-k: #e48a62; --vx-code-line: #403d37; --vx-mark: rgba(228, 138, 98, .42);
    --vx-cur: #fff; --vx-cur-line: #181715; } }
  #vx-spot { position: fixed; left: 0; top: 0; width: 0; height: 0; border-radius: 8px; opacity: 0;
    box-shadow: 0 0 0 3000px var(--vx-dim), 0 0 0 2px var(--vx-acc); transition: opacity .35s ease; }
  #vx-scrim { position: fixed; inset: 0; background: var(--vx-bg); opacity: 0; transition: opacity .45s ease; }
  #vx-card { position: fixed; inset: 0; display: flex; align-items: center; justify-content: center; opacity: 0; transition: opacity .4s ease; }
  #vx-card .in { width: 940px; transform: translateY(10px); transition: transform .5s cubic-bezier(.2, .7, .2, 1), opacity .22s ease; }
  #vx-card.on .in { transform: none; }
  #vx-card .lb { font: 500 15px/1 var(--mono); text-transform: uppercase; letter-spacing: .09em; color: var(--vx-acc); margin-bottom: 22px; }
  #vx-card h1 { margin: 0; font-size: 58px; line-height: 1.08; font-weight: 650; letter-spacing: -.025em; }
  #vx-card h2 { margin: 0; font-size: 44px; line-height: 1.12; font-weight: 650; letter-spacing: -.02em; }
  #vx-card .sub { margin: 18px 0 0; font-size: 25px; line-height: 1.4; color: var(--vx-ink2); max-width: 800px; }
  #vx-card .by { margin-top: 44px; padding-top: 18px; border-top: 1px solid var(--vx-line); font: 19px/1.55 var(--mono); color: var(--vx-ink2); }
  #vx-card ol { list-style: none; margin: 34px 0 0; padding: 0; border-top: 1px solid var(--vx-line); }
  #vx-card li { display: flex; gap: 22px; align-items: baseline; padding: 18px 0; border-bottom: 1px solid var(--vx-line2); font-size: 28px; line-height: 1.3; font-weight: 500; }
  #vx-card li .n { font: 500 17px/1 var(--mono); color: var(--vx-acc); flex: none; width: 30px; }
  #vx-card li small { display: block; font-size: 19px; font-weight: 400; color: var(--vx-ink2); margin-top: 5px; }
  #vx-card .big { font-size: 148px; line-height: 1; font-weight: 650; letter-spacing: -.04em; margin: 6px 0 0; }
  #vx-card .big span { font-size: 60px; font-weight: 500; letter-spacing: -.02em; color: var(--vx-ink2); }
  #vx-card pre { margin: 30px 0 0; padding: 26px 30px; background: var(--vx-code); color: var(--vx-code-ink); border: 1px solid var(--vx-code-line); border-radius: 6px; font: 21px/1.95 var(--mono); white-space: pre; }
  #vx-card pre .c { color: var(--vx-code-c); }
  #vx-card pre .k { color: var(--vx-code-k); }
  #vx-card pre .ln { display: block; }
  #vx-card [data-r] { opacity: 0; transform: translateY(8px); transition: opacity .45s ease, transform .45s cubic-bezier(.2, .7, .2, 1); }
  #vx-card [data-r].on { opacity: 1; transform: none; }
  #vx-card .dim { opacity: .35 !important; }
  #vx-cap { position: fixed; left: 44px; bottom: 40px; max-width: 880px; padding: 15px 22px 17px; border-radius: 6px; background: var(--vx-plate); color: var(--vx-plate-ink);
    opacity: 0; transform: translateY(10px); transition: opacity .35s ease, transform .4s cubic-bezier(.2, .7, .2, 1); }
  #vx-cap.on { opacity: 1; transform: none; }
  #vx-cap .lb { font: 500 12.5px/1 var(--mono); text-transform: uppercase; letter-spacing: .09em; color: var(--vx-plate-lb); margin-bottom: 9px; }
  #vx-cap .tx { font-size: 24px; line-height: 1.3; font-weight: 500; }
  #vx-cap .tx b { color: var(--vx-plate-b); font-weight: 650; }
  #vx-tag { position: fixed; right: 22px; bottom: 18px; padding: 7px 11px 8px; border-radius: 4px; background: var(--vx-plate); color: var(--vx-plate-ink);
    font: 500 12px/1 var(--mono); text-transform: uppercase; letter-spacing: .08em; opacity: 0; transition: opacity .4s ease; }
  #vx-tag.on { opacity: .92; }
  #vx-card .note { margin-top: 22px; font-size: 22px; line-height: 1.4; color: var(--vx-ink); max-width: 860px; }
  #vx-card .note small { display: block; font-size: 18px; color: var(--vx-ink2); margin-top: 6px; }
  #vx-card pre.md { font-size: 18px; line-height: 1.55; white-space: pre-wrap; padding: 22px 26px; margin-top: 24px; }
  #vx-card pre.md .ln { margin-bottom: 9px; }
  #vx-cur { position: fixed; left: 0; top: 0; width: 26px; height: 26px; opacity: 0; transition: opacity .3s ease; will-change: transform; }
  #vx-cur svg { display: block; transition: transform .12s ease; transform-origin: 4px 3px; filter: drop-shadow(0 1px 2px rgba(0, 0, 0, .3)); }
  #vx-cur.down svg { transform: scale(.86); }
  .vx-ring { position: fixed; width: 14px; height: 14px; margin: -7px 0 0 -7px; border-radius: 50%; border: 2.5px solid var(--vx-acc); animation: vx-ring .6s ease-out forwards; }
  @keyframes vx-ring { from { transform: scale(.6); opacity: .95; } to { transform: scale(4.4); opacity: 0; } }
  .vx-mark { background-image: linear-gradient(var(--vx-mark), var(--vx-mark)); background-repeat: no-repeat; background-size: 0% 100%;
    transition: background-size var(--vx-ms, 900ms) linear; border-radius: 2px; }
  .vx-mark.on { background-size: 100% 100%; }
  #__nuxt { transform-origin: 0 0; }
  `;
  document.head.appendChild(style);

  const root = document.createElement('div');
  root.id = 'vx';
  root.innerHTML = `<div id="vx-spot"></div><div id="vx-tag">демо · синтетические интервью</div><div id="vx-cap"></div><div id="vx-cur"><svg width="26" height="26" viewBox="0 0 26 26"><path d="M4 3l0 17.5 4.6-4.3 3 6.9 3.1-1.4-3-6.7 6.3-.3z" style="fill: var(--vx-cur); stroke: var(--vx-cur-line)" stroke-width="1.6" stroke-linejoin="round"/></svg></div><div id="vx-scrim"></div><div id="vx-card"><div class="in"></div></div>`;
  document.body.appendChild(root);
  const $ = (id) => document.getElementById(id);
  const spotEl = $('vx-spot'), capEl = $('vx-cap'), scrimEl = $('vx-scrim'), cardEl = $('vx-card'), curEl = $('vx-cur');
  const app = () => document.getElementById('__nuxt');

  // Курсор едет за настоящей мышью: наведение и клики в приложении настоящие
  document.addEventListener('mousemove', (e) => { curEl.style.opacity = 1; curEl.style.transform = `translate(${e.clientX - 4}px, ${e.clientY - 3}px)`; }, true);
  document.addEventListener('mousedown', (e) => {
    curEl.classList.add('down');
    const r = document.createElement('div'); r.className = 'vx-ring'; r.style.left = e.clientX + 'px'; r.style.top = e.clientY + 'px';
    root.appendChild(r); setTimeout(() => r.remove(), 700);
  }, true);
  document.addEventListener('mouseup', () => curEl.classList.remove('down'), true);

  // Подсветка: рамка едет за элементами с data-vx-spot, остальное затемнено
  let cur = null, pad = 10;
  const tick = () => {
    const els = [...document.querySelectorAll('[data-vx-spot]')];
    if (els.length) {
      let l = 1e9, t = 1e9, r = -1e9, b = -1e9;
      for (const e of els) { const q = e.getBoundingClientRect(); if (!q.width && !q.height) continue; l = Math.min(l, q.left); t = Math.min(t, q.top); r = Math.max(r, q.right); b = Math.max(b, q.bottom); }
      if (r > l) {
        const tg = { l: l - pad, t: t - pad, w: r - l + pad * 2, h: b - t + pad * 2 };
        if (!cur) cur = tg;
        else for (const k in tg) cur[k] += (tg[k] - cur[k]) * 0.32;
        spotEl.style.transform = `translate(${cur.l}px, ${cur.t}px)`; spotEl.style.width = cur.w + 'px'; spotEl.style.height = cur.h + 'px';
        spotEl.style.opacity = 1;
      }
    } else if (cur) { spotEl.style.opacity = 0; if (!tick.t) tick.t = setTimeout(() => { if (!document.querySelector('[data-vx-spot]')) cur = null; tick.t = 0; }, 400); }
    requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);

  // Приближение: transform на корне приложения, слой эффектов не масштабируется
  const z = { s: 1, x: 0, y: 0 };
  const ease = (p) => (p < 0.5 ? 4 * p * p * p : 1 - Math.pow(-2 * p + 2, 3) / 2);

  window.__vx = {
    spotPad(p) { pad = p; },
    /** rect — в текущих координатах экрана; ax, ay — куда на экране поставить его центр (доли) */
    zoom(rect, scale, ms = 900, ax = 0.5, ay = 0.5) {
      const el = app();
      let nx = 0, ny = 0;
      if (rect && scale !== 1) {
        const cx = (rect.x + rect.width / 2 - z.x) / z.s, cy = (rect.y + rect.height / 2 - z.y) / z.s;
        nx = Math.min(0, Math.max(W() - W() * scale, W() * ax - cx * scale));
        ny = Math.min(0, Math.max(H() - H() * scale, H() * ay - cy * scale));
      } else scale = 1;
      z.s = scale; z.x = nx; z.y = ny;
      el.style.transition = `transform ${ms}ms cubic-bezier(.5, 0, .15, 1)`;
      el.style.transform = scale === 1 ? 'none' : `translate(${nx}px, ${ny}px) scale(${scale})`;
    },
    /** Плавная прокрутка контейнера так, чтобы элемент встал на долю at высоты контейнера */
    scroll(el, at = 0.35, ms = 800, box = null) {
      let c = box || el.parentElement;
      while (c && !(c.scrollHeight > c.clientHeight + 4 && /auto|scroll/.test(getComputedStyle(c).overflowY))) c = c.parentElement;
      if (!c) return;
      c.style.scrollBehavior = 'auto';
      const er = el.getBoundingClientRect(), cr = c.getBoundingClientRect();
      const from = c.scrollTop;
      const to = Math.max(0, Math.min(c.scrollHeight - c.clientHeight, from + (er.top - cr.top) / z.s - c.clientHeight * at));
      const t0 = performance.now();
      const step = (now) => { const p = Math.min(1, (now - t0) / ms); c.scrollTop = from + (to - from) * ease(p); if (p < 1) requestAnimationFrame(step); };
      requestAnimationFrame(step);
    },
    cap(label, text) {
      if (!text) { capEl.classList.remove('on'); return; }
      const show = () => { capEl.innerHTML = (label ? `<div class="lb">${label}</div>` : '') + `<div class="tx">${text}</div>`; capEl.classList.add('on'); };
      if (capEl.classList.contains('on')) { capEl.classList.remove('on'); setTimeout(show, 300); } else show();
    },
    card(html, scrim) {
      scrim = scrim ?? 0.985;
      if (!html) { cardEl.style.opacity = 0; cardEl.classList.remove('on'); scrimEl.style.opacity = 0; return; }
      const inner = cardEl.querySelector('.in');
      if (cardEl.classList.contains('on')) { inner.style.opacity = 0; setTimeout(() => { inner.innerHTML = html; inner.style.opacity = 1; }, 240); }
      else { inner.innerHTML = html; inner.style.opacity = 1; }
      scrimEl.style.opacity = scrim; cardEl.style.opacity = 1; cardEl.classList.add('on');
    },
    reveal(n) { cardEl.querySelectorAll(`[data-r="${n}"]`).forEach((e) => e.classList.add('on')); },
    dimExcept(n) { cardEl.querySelectorAll('[data-r]').forEach((e) => e.classList.toggle('dim', e.dataset.r !== String(n))); },
    /** Маркер по тексту внутри root: от начала from до конца to */
    mark(rootEl, from, to, ms = 900) {
      const nodes = []; const w = document.createTreeWalker(rootEl, NodeFilter.SHOW_TEXT);
      let all = ''; for (let n = w.nextNode(); n; n = w.nextNode()) { nodes.push({ n, at: all.length }); all += n.data; }
      const a = all.indexOf(from); if (a < 0) return 'нет начала: ' + from;
      const e0 = all.indexOf(to, a); if (e0 < 0) return 'нет конца: ' + to;
      const b = e0 + to.length;
      const spans = [];
      for (const { n, at } of nodes) {
        const s = Math.max(a, at), e = Math.min(b, at + n.data.length);
        if (s >= e) continue;
        const r = document.createRange(); r.setStart(n, s - at); r.setEnd(n, e - at);
        const sp = document.createElement('span'); sp.className = 'vx-mark'; r.surroundContents(sp); spans.push(sp);
      }
      const total = spans.reduce((k, sp) => k + sp.textContent.length, 0) || 1;
      let delay = 0;
      spans.forEach((sp) => { const d = ms * sp.textContent.length / total; sp.style.setProperty('--vx-ms', d + 'ms'); setTimeout(() => sp.classList.add('on'), 30 + delay); delay += d; });
      return 'ok';
    },
    unmark() { document.querySelectorAll('.vx-mark').forEach((sp) => { const p = sp.parentNode; sp.replaceWith(...sp.childNodes); p.normalize(); }); },
    hideCursor() { curEl.style.opacity = 0; },
    tag(on) { document.getElementById('vx-tag').classList.toggle('on', !!on); },
    /** Шторка цвета фона: закрыть экран на время смены страницы */
    wipe(on) { scrimEl.style.transition = 'opacity .28s ease'; scrimEl.style.opacity = on ? 1 : 0; if (!on) setTimeout(() => { scrimEl.style.transition = ''; }, 320); },
    go(path) { return document.getElementById('__nuxt').__vue_app__.config.globalProperties.$router.push(path); },
  };
})();

import type { HypothesisView, ObsType, ObservationView, QuoteStatus, RunReport, RunStatus, StepStatus, Verdict } from '~/composables/api';

export function timecode(sec: number | null | undefined): string {
  if (sec === null || sec === undefined) return '';
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  const s = Math.floor(sec % 60);
  const mm = String(m).padStart(h ? 2 : 1, '0');
  return `${h ? `${h}:` : ''}${mm}:${String(s).padStart(2, '0')}`;
}

/** 1 интервью, 2 интервью… — для слов, которые склоняются: plural(n, ['цитата','цитаты','цитат']) */
export function plural(n: number, forms: [string, string, string]): string {
  const a = Math.abs(n) % 100;
  const b = a % 10;
  if (a > 10 && a < 20) return forms[2];
  if (b > 1 && b < 5) return forms[1];
  if (b === 1) return forms[0];
  return forms[2];
}

export const dateTime = (iso: string) =>
  new Date(iso).toLocaleString('ru-RU', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });

export const OBS_TYPE: Record<ObsType, string> = { pain: 'боль', need: 'потребность', behavior: 'поведение' };

export const RUN_STATUS: Record<RunStatus, { text: string; cls: string }> = {
  queued: { text: 'в очереди', cls: 'muted' },
  running: { text: 'идёт разбор', cls: 'st-warn' },
  done: { text: 'готово', cls: 'st-ok' },
  partial: { text: 'готово частично', cls: 'st-warn' },
  failed: { text: 'ошибка', cls: 'st-bad' },
};

export const STEP_STATUS: Record<StepStatus, { text: string; cls: string }> = {
  pending: { text: 'ждёт', cls: 'muted' },
  running: { text: 'идёт', cls: 'st-warn' },
  done: { text: 'готово', cls: 'st-ok' },
  failed: { text: 'ошибка', cls: 'st-bad' },
  skipped: { text: 'пропущен', cls: 'muted' },
};

export const VERDICT: Record<Verdict, { text: string; cls: string }> = {
  supported: { text: 'подтверждается', cls: 'st-ok' },
  refuted: { text: 'опровергается', cls: 'st-bad' },
  mixed: { text: 'неоднозначно', cls: 'st-warn' },
  no_data: { text: 'нет данных', cls: 'muted' },
};

/** Вердикт в таблице и бейджах: с заглавной, класс b-<verdict> красит рамку и точку. */
export const VERDICT_BADGE: Record<Verdict, string> = {
  supported: 'Подтверждается', refuted: 'Опровергается', mixed: 'Неоднозначно', no_data: 'Мало данных',
};

export const REJECT_REASON: Partial<Record<QuoteStatus, string>> = {
  not_found: 'нет в расшифровке',
  interviewer: 'это слова интервьюера',
};

export const PII_LABEL: Record<string, [string, string, string]> = {
  name: ['имя', 'имени', 'имён'],
  fio: ['ФИО', 'ФИО', 'ФИО'],
  phone: ['телефон', 'телефона', 'телефонов'],
  email: ['почта', 'почты', 'почт'],
  nick: ['ник', 'ника', 'ников'],
  school: ['школа', 'школы', 'школ'],
};

export function piiLine(pii: Record<string, number>): string {
  const parts = Object.entries(pii)
    .filter(([, n]) => n > 0)
    .map(([k, n]) => `${n} ${PII_LABEL[k] ? plural(n, PII_LABEL[k]) : k}`);
  return parts.length ? `скрыто: ${parts.join(', ')}` : 'персональных данных не найдено';
}

export const stepTitle = (name: string, interview: { n: number; filename: string } | null) => {
  if (name.startsWith('extract:')) return interview ? `Интервью ${interview.n}: наблюдения и проверка цитат` : 'Интервью: наблюдения';
  if (name === 'themes') return 'Темы по всем интервью';
  if (name === 'hypotheses') return 'Проверка гипотез';
  return name;
};

export const quoteRef = (o: ObservationView) =>
  [o.interview ? `И${o.interview.n}` : null, o.timecode !== null ? timecode(o.timecode) : null].filter(Boolean).join(' · ');

/** Отчёт в Markdown: команда вставит его в Confluence, Notion или issue. */
export function reportMarkdown(r: RunReport): string {
  // Интервью по номерам: файл и заголовок берём из шагов и цитат, список печатаем один раз
  const ivs = new Map<number, { filename: string; title: string | null }>();
  for (const s of r.steps) if (s.interview) ivs.set(s.interview.n, { filename: s.interview.filename, title: null });
  const all = [...r.hypotheses.flatMap((h) => [...h.support, ...h.refute]), ...r.themes.flatMap((t) => t.observations), ...r.unthemed];
  for (const o of all) if (o.interview) ivs.set(o.interview.n, { filename: o.interview.filename, title: o.interview.title });
  const nums = [...ivs.keys()].sort((a, b) => a - b);
  const side = (h: HypothesisView, n: number) => {
    const f = h.support.some((o) => o.interview?.n === n);
    const a = h.refute.some((o) => o.interview?.n === n);
    return f && a ? '±' : f ? '+' : a ? '−' : '·';
  };
  const cap = (t: string) => t.charAt(0).toUpperCase() + t.slice(1);
  const pipe = (t: string) => t.replace(/\|/g, '\\|');
  const unq = (h: HypothesisView) => (h.unquoted ?? []).map((n) => `И${n}`).join(', ');
  // Только «И2 · 15:28»: имя файла — в списке интервью выше
  const q = (o: ObservationView) => [`> «${o.quote}» — ${quoteRef(o)}`, ''];

  const out: string[] = [`# ${r.study.title}`, ''];
  if (r.study.goal) out.push(`**Цель:** ${r.study.goal}`, '');
  out.push(
    `Разбор ${dateTime(r.createdAt)}, ${r.model}. Цитат проверено по расшифровкам: ${r.stats.exact + r.stats.fuzzy}, отброшено: ${r.stats.rejected}.`,
    '',
  );
  if (nums.length) {
    out.push('**Интервью:**', '');
    for (const n of nums) {
      const iv = ivs.get(n)!;
      out.push(`- И${n} — ${iv.filename}${iv.title ? `, ${iv.title}` : ''}`);
    }
    out.push('');
  }
  if (r.hypotheses.length) {
    out.push('## Гипотезы', '');
    out.push(`| Гипотеза | ${nums.map((n) => `И${n}`).join(' | ')} | Вердикт |`, `| --- |${nums.map(() => ' :-: |').join('')} --- |`);
    for (const h of r.hypotheses) {
      const flags = `${h.count.mismatch ? ' ≠' : ''}${h.unquoted?.length ? ` (${unq(h)} без цитат)` : ''}`;
      out.push(`| ${h.code}. ${pipe(h.text)} | ${nums.map((n) => side(h, n)).join(' | ')} | ${VERDICT_BADGE[h.verdict]}${flags} |`);
    }
    out.push(
      '',
      '+ цитата «за», − «против», ± и то и другое, · цитат нет. Вердикт ставит модель; код считает интервью с цитатами: «подтверждается» — если «за» больше половины и вдвое больше, чем «против». ≠ — вердикт не сходится с этим счётом.',
      '',
    );
    for (const h of r.hypotheses) {
      out.push(`### ${h.code}. ${h.text}`, '', `**${VERDICT_BADGE[h.verdict]}.** ${h.rationale}`, '');
      const c = h.count;
      out.push(`За — ${c.forN} из ${c.total} ${plural(c.total, ['интервью', 'интервью', 'интервью'])}, против — ${c.againstN}${c.mismatch ? '. ≠ Вердикт модели не сходится со счётом по цитатам.' : '.'}`, '');
      if (h.unquoted?.length) out.push(`≠ Модель упоминает ${unq(h)}, но цитат оттуда по этой гипотезе нет — довод не проверить по отчёту.`, '');
      if (h.support.length) out.push('За:', '', ...h.support.flatMap(q));
      if (h.refute.length) out.push('Против:', '', ...h.refute.flatMap(q));
    }
  }
  out.push('## Темы', '');
  for (const t of r.themes) {
    const who = `${t.respondentCount} из ${nums.length} ${plural(nums.length, ['интервью', 'интервью', 'интервью'])}${t.isSignal ? ', сигнал' : ''}`;
    out.push(`### ${t.title} (${who})`, '', t.description, '', ...t.observations.flatMap(q));
  }
  if (typeof window !== 'undefined') out.push('---', '', `Отчёт: ${window.location.href}`, '');
  return out.join('\n');
}

export function download(filename: string, text: string) {
  const url = URL.createObjectURL(new Blob([text], { type: 'text/markdown;charset=utf-8' }));
  const a = Object.assign(document.createElement('a'), { href: url, download: filename });
  a.click();
  URL.revokeObjectURL(url);
}

/** Сначала по одной цитате из каждого интервью, потом остальные: под темой видно, что она не из одного разговора. */
export function spread(obs: ObservationView[]): ObservationView[] {
  const groups = new Map<number, ObservationView[]>();
  for (const o of obs) {
    const n = o.interview?.n ?? 0;
    groups.set(n, [...(groups.get(n) ?? []), o]);
  }
  const lists = [...groups.entries()].sort(([a], [b]) => a - b).map(([, l]) => l);
  const out: ObservationView[] = [];
  for (let i = 0; out.length < obs.length; i++) for (const l of lists) if (l[i]) out.push(l[i]!);
  return out;
}

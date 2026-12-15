<script setup lang="ts">
const route = useRoute();
const id = route.params.id as string;
// lazy: страница рисуется сразу, пока данные едут — скелетон
const { data: run, error, status, refresh } = useAsyncData(`run-${id}`, () => api<RunReport>(`/runs/${id}`), { lazy: true });
const access = useCapabilities();
const isDemo = computed(() => !!run.value?.study.isDemo);

// Открытое исследование для сайдбара
const activeStudy = useState<string | null>('activeStudy');
watch(() => run.value?.study.id, (v) => { if (v) activeStudy.value = v; }, { immediate: true });

// Пока разбор идёт — опрашиваем раз в 2 с. Страницу можно закрыть: разбор идёт на сервере.
const active = computed(() => run.value?.status === 'queued' || run.value?.status === 'running');
let timer: ReturnType<typeof setInterval> | undefined;
// Сколько опросов подряд разбор стоит в очереди: через минуту подсказываем проверить воркер
const queuedPolls = ref(0);
watch(
  active,
  (on) => {
    clearInterval(timer);
    queuedPolls.value = 0;
    if (on)
      timer = setInterval(() => {
        queuedPolls.value = run.value?.status === 'queued' ? queuedPolls.value + 1 : 0;
        refresh();
      }, 2000);
  },
  { immediate: true },
);
onUnmounted(() => clearInterval(timer));

// Сайдбар показывает ссылку на последний отчёт: обновляем список, когда разбор сменил статус
watch(() => run.value?.status, (now, before) => { if (before && now !== before) refreshNuxtData('studies'); });

const hasReport = computed(() => !!run.value && (run.value.status === 'done' || run.value.status === 'partial'));
const failedSteps = computed(() => run.value?.steps.filter((s) => s.status === 'failed') ?? []);
// Интервью разбора — по шагам извлечения: столбцы матрицы и вкладки расшифровки
const interviews = computed(() => {
  const by = new Map<number, string>();
  for (const s of run.value?.steps ?? []) if (s.name.startsWith('extract:') && s.interview) by.set(s.interview.n, s.interview.filename);
  return [...by].map(([n, filename]) => ({ n, filename })).sort((a, b) => a.n - b.n);
});
const nums = computed(() => interviews.value.map((i) => i.n));
const titles = computed(() => Object.fromEntries(interviews.value.map((i) => [i.n, i.filename])));
const interviewTotal = computed(() => interviews.value.length);
const duration = computed(() => {
  const r = run.value;
  if (!r?.finishedAt) return null;
  return `${Math.round((+new Date(r.finishedAt) - +new Date(r.createdAt)) / 1000)} с`;
});

// Продолжить с упавшего шага
const resuming = ref(false);
const resumeError = ref('');
const needPassword = ref(access.value?.runMode === 'password');
const password = useRunPassword();
async function resume() {
  if (resuming.value) return;
  resuming.value = true;
  resumeError.value = '';
  try {
    await api(`/runs/${id}/resume`, { method: 'POST', headers: { 'x-run-password': password.value } });
    await refresh();
  } catch (e) {
    if ((e as { statusCode?: number }).statusCode === 403) needPassword.value = true;
    resumeError.value = errorText(e);
  } finally {
    resuming.value = false;
  }
}

// Гипотезы × интервью: какое интервью дало цитату «за», «против», обе или ни одной
const side = (h: HypothesisView, n: number) => {
  const f = h.support.some((o) => o.interview?.n === n);
  const a = h.refute.some((o) => o.interview?.n === n);
  return f && a ? 'both' : f ? 'for' : a ? 'against' : 'none';
};
const position = { for: 'за', against: 'против', both: 'за и против', none: 'нет цитат' };
const selected = ref<Record<string, number | undefined>>({});
function filterBy(h: HypothesisView, n: number) {
  selected.value[h.code] = selected.value[h.code] === n ? undefined : n;
  hypState.value[h.code] = true;
  showDetails(h);
}
function showDetails(h: HypothesisView) {
  nextTick(() => {
    const row = document.getElementById(`hyp-${h.code}`);
    if (row && row.getBoundingClientRect().bottom > window.innerHeight - 260) row.scrollIntoView({ block: 'start' });
  });
}
const themeHas = (t: Theme, n: number) => (t.observations.some((o) => o.interview?.n === n) ? 'has' : 'none');
const unq = (h: HypothesisView) => h.unquoted.map((n) => `И${n}`).join(', ');
const ivWord = (n: number) => plural(n, ['интервью', 'интервью', 'интервью']);
const qUnit = (n: number) => plural(n, ['цитата', 'цитаты', 'цитат']);

// Коротко: абзац из счёта по гипотезам и самой широкой темы
const lede = computed(() => {
  const r = run.value;
  if (!r) return '';
  const parts: string[] = [];
  if (r.hypotheses.length) {
    const by = (v: Verdict) => r.hypotheses.filter((h) => h.verdict === v).length;
    const LEDE: Record<Verdict, [string, string, string]> = {
      supported: ['подтверждается', 'подтверждаются', 'подтверждаются'],
      refuted: ['опровергается', 'опровергаются', 'опровергаются'],
      mixed: ['неоднозначна', 'неоднозначны', 'неоднозначны'],
      no_data: ['— мало данных', '— мало данных', '— мало данных'],
    };
    const list = (['supported', 'refuted', 'mixed', 'no_data'] as Verdict[])
      .filter((v) => by(v))
      .map((v) => `${by(v)} ${plural(by(v), LEDE[v])}`);
    parts.push(`Из ${r.hypotheses.length} ${plural(r.hypotheses.length, ['гипотезы', 'гипотез', 'гипотез'])}: ${list.join(', ')}.`);
    const mis = r.hypotheses.filter((h) => h.count.mismatch).length;
    if (mis) parts.push(`У ${mis} из них вердикт модели не сходится со счётом по цитатам, это отмечено.`);
  }
  const top = [...r.themes].sort((a, b) => b.respondentCount - a.respondentCount)[0];
  if (top) parts.push(`Самая широкая тема: «${top.title}» (${top.respondentCount} из ${interviewTotal.value} ${ivWord(interviewTotal.value)}).`);
  const sig = r.themes.filter((t) => t.isSignal).length;
  if (sig) parts.push(`${sig} ${plural(sig, ['тема', 'темы', 'тем'])} — ${plural(sig, ['сигнал', 'сигналы', 'сигналы'])}: ${plural(sig, ['встречается', 'встречаются', 'встречаются'])} только в 1–2 интервью.`);
  return parts.join(' ');
});

// Строки гипотез раскрываются независимо: состояние — по коду гипотезы
const hypState = ref<Record<string, boolean>>({});
const hypOpen = (h: HypothesisView) => !!hypState.value[h.code];
const toggleHyp = (h: HypothesisView) => (hypState.value[h.code] = !hypState.value[h.code]);
const themeState = ref<Record<string, boolean>>({});
const themeOpen = (t: Theme, i: number) => themeState.value[t.id] ?? i === 0;

const sections = computed(() => [
  { id: 's-sum', text: 'Сводка', n: '', hint: 'Главное: вердикты по гипотезам' },
  { id: 's-themes', text: 'Темы', n: run.value?.themes.length ?? 0, show: true, hint: 'О чём говорили в нескольких интервью' },
  { id: 's-review', text: 'На проверку', n: run.value?.review.length ?? 0, show: !!run.value?.review.length, hint: 'Расхождения с расшифровкой' },
  { id: 's-excluded', text: 'Исключено', n: run.value?.excluded.length ?? 0, show: !!run.value?.excluded.length, hint: 'Цитаты, которые можно вернуть в отчёт' },
  { id: 's-rej', text: 'Отброшено', n: run.value?.rejected.length ?? 0, show: !!run.value?.rejected.length, hint: 'Цитаты модели, которых нет в расшифровках: в выводы не попали' },
  { id: 's-un', text: 'Без темы', n: run.value?.unthemed.length ?? 0, show: !!run.value?.unthemed.length, hint: 'Проверенные цитаты, которые не вошли ни в одну тему' },
].filter((s) => s.show !== false));
const current = ref('s-sum');
const scrollEl = ref<HTMLElement>();
// После клика по вкладке scroll-spy молчит, пока идёт плавная прокрутка: иначе подсветка прыгает через соседние разделы
let lockUntil = 0;
function go(sec: string) {
  current.value = sec;
  lockUntil = Date.now() + 900;
  nextTick(() => document.getElementById(sec)?.scrollIntoView({ block: 'start' }));
}
let io: IntersectionObserver | undefined;
function observeSections() {
  io?.disconnect();
  io = new IntersectionObserver(
    (es) => es.forEach((e) => e.isIntersecting && Date.now() > lockUntil && !atBottom() && (current.value = e.target.id)),
    { rootMargin: '-10% 0px -80% 0px' },
  );
  sections.value.forEach((s) => { const el = document.getElementById(s.id); if (el) io!.observe(el); });
}
// Последний раздел короткий и может не дойти до верха экрана: при достижении низа страницы подсвечиваем его
function atBottom() {
  const el = scrollEl.value;
  const box = el && el.scrollHeight > el.clientHeight + 1 ? el : document.documentElement;
  return box.scrollTop > 0 && box.scrollTop + box.clientHeight >= box.scrollHeight - 4;
}
function onScroll() {
  if (Date.now() > lockUntil && sections.value.length && atBottom()) current.value = sections.value.at(-1)!.id;
}
const ready = ref(false);
onMounted(() => {
  ready.value = true;
  scrollEl.value?.addEventListener('scroll', onScroll, { passive: true });
  window.addEventListener('scroll', onScroll, { passive: true });
});
watch([hasReport, ready, sections], async ([has, rd]) => {
  if (!has || !rd) return;
  if (!sections.value.some((s) => s.id === current.value)) current.value = 's-sum';
  await nextTick();
  observeSections();
}, { immediate: true });
onUnmounted(() => {
  io?.disconnect();
  scrollEl.value?.removeEventListener('scroll', onScroll);
  window.removeEventListener('scroll', onScroll);
});

// Цитата → расшифровка рядом с отчётом. Закрыта, пока не кликнули по цитате.
const opened = ref<ObservationView | null>(null);
const allObs = computed(() => {
  const r = run.value;
  if (!r) return [];
  return [...r.hypotheses.flatMap((h) => [...h.support, ...h.refute]), ...r.themes.flatMap((t) => t.observations), ...r.unthemed, ...r.review, ...r.excluded];
});
const availableInterviews = computed(() => interviews.value.filter((i) => allObs.value.some((o) => o.interview?.n === i.n)));
function openIv(n: number) {
  const o = allObs.value.find((x) => x.interview?.n === n && x.turnIndex !== null);
  if (o) opened.value = o;
}

const changing = ref(false);
const changeError = ref('');
const excluded = computed(() => run.value?.excluded.some((o) => o.id === opened.value?.id));
watch(opened, () => { changeError.value = ''; });
async function toggleExcluded() {
  const o = opened.value;
  if (!o || changing.value) return;
  changing.value = true;
  changeError.value = '';
  try {
    await api(`/runs/${id}/observations/${o.id}`, { method: 'PATCH', body: { excluded: !excluded.value } });
    await refresh();
    for (const h of run.value?.hypotheses ?? []) {
      const n = selected.value[h.code];
      if (n && side(h, n) === 'none') selected.value[h.code] = undefined;
    }
  } catch (e) {
    changeError.value = errorText(e);
  } finally {
    changing.value = false;
  }
}

function exportMd() {
  if (!run.value) return;
  const date = new Date(run.value.createdAt).toISOString().slice(0, 10);
  download(`${run.value.study.title.replace(/[^\p{L}\p{N}]+/gu, '-')}-${date}.md`, reportMarkdown(run.value));
}
</script>

<template>
  <div class="runview" :class="{ 'pane-on': opened }">
    <div class="view">
      <AppBar :crumbs="[run ? { text: run.study.title, to: `/studies/${run.study.id}` } : error ? { text: 'Исследования', to: '/' } : { text: '…' }, { text: hasReport ? 'Отчёт' : 'Разбор' }]">
        <NuxtLink v-if="run && !active && !isDemo" :to="`/studies/${run.study.id}`" class="btn hide-m">Новый разбор</NuxtLink>
        <button v-if="hasReport" class="btn primary" @click="exportMd">Экспорт .md</button>
      </AppBar>
      <nav v-if="hasReport" class="tabs" aria-label="Разделы отчёта">
        <a v-for="s in sections" :key="s.id" :href="`#${s.id}`" :title="s.hint" :class="{ on: current === s.id }" @click.prevent="go(s.id)">{{ s.text }}<span v-if="s.n !== ''" class="c">{{ s.n }}</span></a>
      </nav>

      <div ref="scrollEl" class="scroll">
        <main class="content">
          <div v-if="!run && !error" class="stack">
            <div class="skeleton" style="width: 45%; height: 32px" />
            <div v-for="i in 5" :key="i" class="skeleton" :style="{ width: `${85 - i * 9}%` }" />
          </div>

          <div v-else-if="error && !run" class="notice bad stack" style="--gap: 10px">
            <p>{{ errorText(error) }}</p>
            <div class="row">
              <button v-if="!isNotFound(error)" class="btn small" @click="refresh()">Повторить</button>
              <NuxtLink to="/" class="btn small">К списку</NuxtLink>
            </div>
          </div>

          <template v-else-if="run">
            <header id="s-sum" class="head">
              <h1>{{ run.study.title }}</h1>
              <p v-if="isDemo" class="hint">Демо · {{ interviewTotal }} синтетических интервью · только просмотр</p>
              <p v-if="run.study.goal" class="goal">{{ run.study.goal }}</p>
              <div class="facts">
                <span :class="RUN_STATUS[run.status].cls">● {{ RUN_STATUS[run.status].text }}</span>
                <span>{{ dateTime(run.createdAt) }}</span>
                <span v-if="hasReport"><b>{{ run.stats.exact }}</b> {{ plural(run.stats.exact, ['дословная цитата', 'дословные цитаты', 'дословных цитат']) }}</span>
                <span v-if="hasReport && run.excluded.length"><button class="link" @click="go('s-excluded')">из них {{ run.excluded.length }} исключено вручную</button></span>
                <span v-if="hasReport && run.review.length"><button class="link st-warn" @click="go('s-review')">{{ run.review.length }} на проверку</button></span>
                <span v-if="hasReport && run.stats.rejected"><button class="link" @click="go('s-rej')">{{ run.stats.rejected }} {{ plural(run.stats.rejected, ['отброшена', 'отброшены', 'отброшено']) }}</button></span>
                <span v-if="run.status !== 'queued'">{{ run.model }}</span>
              </div>
              <p v-if="error" class="field-error">Обновление не пришло: {{ errorText(error) }}. Пробую ещё раз.</p>
            </header>

            <!-- Идёт разбор -->
            <section v-if="active" class="block">
              <p class="muted" style="margin-bottom: 12px; max-width: 70ch">
                {{ run.status === 'queued' ? 'Разбор в очереди.' : 'Модель читает интервью, код сверяет каждую цитату с расшифровкой.' }}
                Страницу можно закрыть — разбор идёт на сервере.
              </p>
              <p v-if="queuedPolls > 30" class="notice warn" style="margin-bottom: 12px">Разбор ждёт в очереди больше минуты. Проверьте, что воркер запущен: <code>docker compose ps worker</code>. Когда воркер поднимется, разбор начнётся сам.</p>
              <RunSteps :steps="run.steps" />
            </section>

            <!-- Ошибки: какой шаг упал и продолжение с этого места -->
            <section v-if="run.status === 'partial' || run.status === 'failed'" class="block notice stack" :class="run.status === 'failed' ? 'bad' : 'warn'" style="--gap: 12px">
              <p v-if="run.status === 'partial'">
                Часть отчёта готова. При продолжении повторятся шаги с ошибками.
                <template v-if="failedSteps.some(s => s.name.startsWith('extract:'))">После разбора недостающих интервью модель заново соберёт темы и проверит гипотезы.</template>
              </p>
              <p v-else>Разбор остановился{{ run.error ? `: ${run.error}` : '' }}. Готовые шаги сохранены, продолжение начнёт с упавшего.</p>
              <ul class="fails">
                <li v-for="s in failedSteps" :key="s.id"><strong>{{ stepTitle(s.name, s.interview) }}</strong> — <span class="muted">{{ s.error }}</span></li>
              </ul>
              <div v-if="needPassword" style="max-width: 320px">
                <label for="pw">Пароль для запуска</label>
                <input id="pw" v-model="password" type="password" autocomplete="off" @keydown.enter="resume" />
              </div>
              <div class="row">
                <button class="btn" :disabled="resuming || (needPassword && !password)" @click="resume">{{ resuming ? 'Запускаю…' : 'Продолжить с упавшего шага' }}</button>
                <span v-if="resumeError" class="field-error" style="margin: 0">{{ resumeError }}</span>
              </div>
            </section>

            <template v-if="hasReport">
              <p v-if="run.excluded.length" class="hint" role="status">
                {{ editedNote }} <button class="link" @click="go('s-excluded')">Посмотреть исключённые цитаты</button>
              </p>
              <p v-if="run.provider === 'mock'" class="notice warn">Тестовый разбор без модели. Аргументы и вердикты сгенерированы для проверки интерфейса.</p>
              <p v-if="!run.stats.exact" class="notice warn">Дословных цитат нет. Для выводов не хватает данных.</p>
              <p v-if="lede" class="lede">{{ lede }}</p>

              <div v-if="run.hypotheses.length" class="block">
                <div class="block-h"><h2>Гипотезы × интервью</h2><span class="mono">Строка открывает все цитаты, ячейка — одно интервью</span></div>
                <div class="frame">
                  <div class="xscroll">
                    <table class="mx">
                      <thead>
                        <tr>
                          <th /><th>Гипотеза</th>
                          <th v-for="n in nums" :key="n" class="iv" :title="titles[n]">И{{ n }}</th>
                          <th class="v">Вердикт модели</th>
                        </tr>
                      </thead>
                      <tbody>
                        <template v-for="h in run.hypotheses" :key="h.code">
                          <tr :id="`hyp-${h.code}`" class="h-row" :class="{ open: hypOpen(h) }" @click="toggleHyp(h)">
                            <td class="code"><button class="rowbtn" :aria-expanded="hypOpen(h)" :aria-label="`${h.code}: цитаты и обоснование`" @click.stop="toggleHyp(h)">{{ h.code }}</button></td>
                            <td class="txt">{{ h.text }}</td>
                            <td v-for="n in nums" :key="n" class="iv">
                              <button class="pick" :disabled="side(h, n) === 'none'" :aria-pressed="selected[h.code] === n"
                                :aria-label="`${h.code}, интервью ${n}, ${position[side(h, n)]}`" @click.stop="filterBy(h, n)">
                                <span class="mobile-n">И{{ n }}</span>
                                <IvCells :nums="[n]" :fn="(k) => side(h, k)" :titles="titles" />
                              </button>
                            </td>
                            <td class="v">
                              <span class="badge" :class="`b-${h.verdict}`">{{ VERDICT_BADGE[h.verdict] }}</span>
                              <span v-if="h.count.mismatch" class="sub neq" title="Вердикт поставила модель, а счёт посчитан кодом по цитатам. Они не сходятся — перепроверьте вручную">≠ не сходится со счётом</span>
                              <span v-if="h.excludedFrom.length" class="sub">Счёт обновлён</span>
                              <span v-if="h.unquoted?.length" class="sub neq" :title="`Модель упоминает ${unq(h)} в обосновании, но цитат оттуда по этой гипотезе нет`">≠ {{ unq(h) }} без цитат</span>
                            </td>
                          </tr>
                          <tr v-if="hypOpen(h)" class="h-det">
                            <td :colspan="nums.length + 3">
                              <div class="count">
                                <span>За — <b>{{ h.count.forN }} {{ ivWord(h.count.forN) }} из {{ h.count.total }}</b>, против — <b>{{ h.count.againstN }}</b></span>
                                <span v-if="bothSides(h)" class="mono">Обе позиции встречаются в {{ bothSides(h) }}</span>
                              </div>
                              <div v-if="h.count.mismatch" class="callout">
                                <span class="neq">≠</span>
                                <span><b>Вердикт расходится со счётом.</b> Модель: «{{ VERDICT[h.verdict].text }}», а по цитатам за — {{ h.count.forN }} из {{ h.count.total }} {{ ivWord(h.count.total) }}, против — {{ h.count.againstN }}. Проверьте цитаты «за» и «против».</span>
                              </div>
                              <div v-if="h.unquoted?.length" class="callout">
                                <span class="neq">≠</span>
                                <span>Модель упоминает {{ unq(h) }}. В текущем счёте нет цитат из этих интервью по этой гипотезе.</span>
                              </div>
                              <p v-if="h.excludedFrom.length" class="hint">
                                {{ reviewChange(h) }} <button class="link" @click="go('s-excluded')">Посмотреть цитаты</button>
                              </p>
                              <p class="why"><span v-if="h.excludedFrom.length" class="mono">Исходный вывод модели · </span>{{ h.rationale }}</p>
                              <EvidenceColumns :h="h" :selected="selected[h.code]" :active-id="opened?.id" @open="opened = $event" @reset="selected[h.code] = undefined" />
                            </td>
                          </tr>
                        </template>
                      </tbody>
                    </table>
                  </div>
                  <div class="legend">
                    <span><span class="mk-c for">+</span>за</span><span><span class="mk-c against">−</span>против</span><span><span class="mk-c both">±</span>и за, и против</span><span><span class="mk-c none">·</span>нет цитат</span>
                    <p class="rule">Вердикт даёт модель. Для подтверждения нужны цитаты за более чем в половине интервью и как минимум двукратный перевес. Для опровержения правило обратное. Знак ≠ указывает на расхождение со счётом.</p>
                  </div>
                </div>
              </div>

              <details class="block steps-d">
                <summary class="mono">Шаги разбора и расход</summary>
                <p class="meta" style="margin-top: 10px">
                  {{ interviewTotal }} {{ ivWord(interviewTotal) }} · {{ run.stats.llmCalls }} {{ plural(run.stats.llmCalls, ['вызов', 'вызова', 'вызовов']) }} модели · ${{ run.stats.costUsd.toFixed(2) }}<template v-if="duration"> · {{ duration }}</template>
                  <template v-if="run.stats.llmFailedCalls"> · {{ run.stats.llmFailedCalls }} {{ plural(run.stats.llmFailedCalls, ['вызов', 'вызова', 'вызовов']) }} с ошибкой</template>
                </p>
                <div style="margin-top: 10px"><RunSteps :steps="run.steps" /></div>
              </details>

              <div id="s-themes" class="block">
                <div class="block-h"><h2>Темы</h2><span class="mono">{{ run.themes.length }} · тема из 1–2 интервью — сигнал</span></div>
                <p v-if="!run.themes.length" class="muted">Темы не собраны.</p>
                <div v-else class="frame">
                  <table class="tt">
                    <template v-for="(t, i) in run.themes" :key="t.id">
                      <tr class="th-row" @click="themeState[t.id] = !themeOpen(t, i)">
                        <td class="no"><button class="rowbtn" :aria-expanded="themeOpen(t, i)" :aria-label="`Тема ${String(i + 1).padStart(2, '0')}: цитаты`" @click.stop="themeState[t.id] = !themeOpen(t, i)">{{ String(i + 1).padStart(2, '0') }}</button></td>
                        <td><span class="tl">{{ t.title }}</span><span v-if="t.isSignal" class="sig" title="Встречается в 1–2 интервью: стоит проверить на следующих">сигнал</span></td>
                        <td class="cv"><IvCells :nums="nums" :fn="(n) => themeHas(t, n)" :titles="titles" /></td>
                        <td class="nq"><span>{{ t.respondentCount }} из {{ interviewTotal }} {{ ivWord(interviewTotal) }}</span><span class="meta">{{ t.observations.length }} {{ qUnit(t.observations.length) }}</span></td>
                      </tr>
                      <tr v-if="themeOpen(t, i)" class="det">
                        <td colspan="4">
                          <p class="desc">{{ t.description }}</p>
                          <QuoteList :obs="t.observations" :active-id="opened?.id" @open="opened = $event" />
                        </td>
                      </tr>
                    </template>
                  </table>
                </div>
              </div>

              <div v-if="run.review.length" id="s-review" class="block">
                <div class="block-h"><h2>На проверку</h2><span class="mono">Расхождения с оригиналом · в счёт не входят</span></div>
                <div class="frame review">
                  <QuoteItem v-for="o in run.review" :key="o.id" :o="o" :active="opened?.id === o.id" @open="opened = $event" />
                </div>
              </div>

              <div v-if="run.excluded.length" id="s-excluded" class="block">
                <div class="block-h"><h2>Исключено вручную</h2><span class="mono">{{ isDemo ? 'Эти цитаты не входят в счёт' : 'Откройте цитату, чтобы вернуть её в отчёт' }}</span></div>
                <div class="frame review">
                  <QuoteItem v-for="o in run.excluded" :key="o.id" :o="o" :active="opened?.id === o.id" @open="opened = $event" />
                </div>
              </div>

              <div v-if="run.rejected.length" id="s-rej" class="block">
                <div class="block-h"><h2>Отброшено проверкой</h2><span class="mono">{{ run.rejected.length }} · в выводы не попали</span></div>
                <div class="frame">
                  <div v-for="o in run.rejected" :key="o.id" class="rej">
                    <span class="mono">{{ o.interview ? `И${o.interview.n}` : '' }}</span>
                    <div>
                      <p class="qt">{{ o.quote }}</p>
                      <p style="margin-top: 4px"><span class="tag-bad">{{ REJECT_REASON[o.quoteStatus] }}</span> <span class="mono"><template v-if="o.summary"> · модель записала: {{ o.summary }}</template></span></p>
                    </div>
                  </div>
                </div>
              </div>

              <div v-if="run.unthemed.length" id="s-un" class="block">
                <div class="block-h"><h2>Без темы</h2><span class="mono">{{ run.unthemed.length }} · проверенные цитаты, которые модель не отнесла ни к одной теме</span></div>
                <div class="frame" style="padding: 4px 12px">
                  <QuoteItem v-for="o in run.unthemed" :key="o.id" :o="o" :active="opened?.id === o.id" @open="opened = $event" />
                </div>
              </div>
              <CopyDemo v-if="isDemo" class="block" :study-id="run.study.id" />
            </template>
          </template>
        </main>
      </div>
    </div>

    <TranscriptPanel v-if="opened" :o="opened" :interviews="availableInterviews" @close="opened = null" @open-iv="openIv">
      <div v-if="run?.status === 'done' && !isDemo && opened.quoteStatus === 'exact'" class="adjust">
        <button class="btn small" :disabled="changing" @click="toggleExcluded">
          {{ changing ? 'Сохраняю…' : excluded ? 'Вернуть в отчёт' : 'Исключить из отчёта' }}
        </button>
        <p class="hint" role="status">{{ excluded ? 'Исключена из всех тем и гипотез этого разбора.' : 'Счёт обновится во всех темах и гипотезах. Цитату можно вернуть.' }}</p>
        <p v-if="changeError" class="field-error" role="alert">{{ changeError }}</p>
      </div>
    </TranscriptPanel>
  </div>
</template>

<style scoped>
.runview { display: contents; }
@media (min-width: 1241px) {
  .runview { display: grid; grid-template-columns: minmax(0, 1fr); height: 100%; min-height: 0; min-width: 0; }
  .runview.pane-on { grid-template-columns: minmax(0, 1fr) 420px; }
}
/* 861–1240: панель расшифровки поверх страницы, но каркас тот же — скролл внутри .scroll, шапка и вкладки на месте */
@media (min-width: 861px) and (max-width: 1240px) {
  .runview { display: grid; grid-template-columns: minmax(0, 1fr); height: 100%; min-height: 0; min-width: 0; }
}
@media (max-width: 860px) { .runview { display: block; } }
.hide-m { }
.tabs { display: flex; gap: 2px; height: 40px; flex: none; align-items: stretch; padding: 0 20px; border-bottom: 1px solid var(--line); overflow-x: auto; scrollbar-width: none; background: var(--bg); }
.tabs a { display: flex; align-items: center; gap: 6px; padding: 0 10px; color: var(--ink-2); border-bottom: 2px solid transparent; margin-bottom: -1px; white-space: nowrap; }
.tabs a:hover { color: var(--ink); }
.tabs a.on { color: var(--ink); border-bottom-color: var(--ink); font-weight: 500; }
.tabs .c { font: 11.5px var(--mono); color: var(--ink-3); }

.facts { display: flex; flex-wrap: wrap; gap: 4px 16px; margin-top: 14px; font: 12px/1.6 var(--mono); color: var(--ink-2); }
.facts > span { white-space: nowrap; }
.facts b { color: var(--ink); font-weight: 500; }
.lede { margin-top: 18px; max-width: 75ch; font-size: 15px; line-height: 1.55; }
.fails { margin: 0; padding-left: 18px; }
.steps-d { margin-top: 14px; }
.steps-d summary { cursor: pointer; padding: 7px 0; }
.steps-d summary:hover { color: var(--ink); }

/* Матрица гипотеза × интервью */
.xscroll { overflow-x: auto; }
.mx { width: 100%; border-collapse: collapse; }
.mx th { font: 500 11px/1 var(--mono); text-transform: uppercase; letter-spacing: .06em; color: var(--ink-3); text-align: left; padding: 10px 12px; border-bottom: 1px solid var(--line); background: var(--bg); white-space: nowrap; }
.mx th.iv, .mx td.iv { text-align: center; width: 30px; padding-left: 0; padding-right: 0; }
.mx th.v, .mx td.v { width: 210px; min-width: 210px; padding-left: 12px; }
.mx .sub { display: block; font: 12px var(--mono); color: var(--ink-3); margin-top: 3px; }
.mx .sub.neq { color: var(--warn); }
.mx td { padding: 11px 12px; border-bottom: 1px solid var(--line); vertical-align: middle; }
.mx tr:last-child td { border-bottom: 0; }
.mx tr.h-row { cursor: pointer; } .mx tr.h-row:hover td { background: var(--hover); }
.mx .code { font: 500 12px var(--mono); color: var(--ink-3); width: 40px; }
.mx td.iv :deep(.mk-c) { width: 22px; height: 22px; font-size: 13px; }
.neq { font: 12px var(--mono); color: var(--warn); }
.legend { display: flex; flex-wrap: wrap; gap: 6px 16px; padding: 10px 12px; border-top: 1px solid var(--line); font: 12px var(--mono); color: var(--ink-3); background: var(--bg); }
.legend > span { display: inline-flex; align-items: center; gap: 6px; }
.legend .mk-c { width: 20px; height: 20px; font-size: 11px; }
.legend .mk-c.none { box-shadow: inset 0 0 0 1px var(--line-2); }
.legend .rule { flex: 0 0 100%; margin: 2px 0 0; font: 12.5px/1.5 var(--sans); color: var(--ink-2); max-width: 90ch; }

/* Гипотезы: раскрытие под строкой таблицы */
/* Раскрывает строку кнопка в первой ячейке, рамку фокуса показываем на всей строке */
.rowbtn:focus-visible { outline: none; }
.mx tr.h-row:has(.rowbtn:focus-visible) { outline: 2px solid var(--sel); outline-offset: -2px; }
.mx tr.h-row.open td { border-bottom-color: transparent; }
.mx tr.h-det td { padding: 0 16px 18px 52px; background: var(--card); }
.mx tr.h-det { scroll-margin-top: 12px; }
.why { margin-top: 12px; max-width: 75ch; }
.callout { margin-top: 12px; display: flex; gap: 10px; padding: 10px 12px; border-radius: 4px; background: var(--warn-soft); font-size: 13.5px; }
.callout b { color: var(--warn); }
.callout .neq { font-size: 15px; line-height: 1.3; }
.count { display: flex; flex-wrap: wrap; align-items: center; gap: 8px 14px; font-size: 13.5px; }
.review { padding: 6px 16px; }
.adjust { margin-top: 12px; }
.pick { display: inline-flex; align-items: center; justify-content: center; width: 30px; min-height: 32px; border-radius: 4px; }
.pick:disabled { cursor: default; }
.pick[aria-pressed="true"], .pick:enabled:hover { box-shadow: inset 0 0 0 1px var(--ink-2); }
.mobile-n { display: none; }

/* Темы — таблица */
.tt { width: 100%; border-collapse: collapse; }
.tt td { border-bottom: 1px solid var(--line); padding: 12px; vertical-align: top; }
.tt tr.th-row { cursor: pointer; } .tt tr.th-row:hover td { background: var(--hover); }
.tt tr.th-row:has(.rowbtn:focus-visible) { outline: 2px solid var(--sel); outline-offset: -2px; }
.tt .no { font: 12px/1.9 var(--mono); color: var(--ink-3); width: 36px; }
.tt .tl { font-weight: 550; line-height: 1.4; }
.tt .cv { width: 1%; white-space: nowrap; }
.tt .cv :deep(.mk-c) { width: 16px; height: 16px; border-radius: 2px; font-size: 0; }
.tt .cv :deep(.mk-c.none) { box-shadow: inset 0 0 0 1px var(--line-2); }
.tt .nq { font: 12px/1.5 var(--mono); color: var(--ink-2); width: 130px; text-align: right; white-space: nowrap; padding-top: 14px; }
.tt .nq > span { display: block; }
.sig { font: 500 11px/1 var(--mono); color: var(--warn); background: var(--warn-soft); border: 1px solid color-mix(in srgb, var(--warn) 35%, transparent); border-radius: 3px; padding: 3px 6px; margin-left: 8px; vertical-align: 1px; white-space: nowrap; }
.tt tr.det td { padding: 0 12px 16px 48px; }
.tt tr.det .desc { color: var(--ink-2); max-width: 75ch; margin-bottom: 8px; }
.tt tr:last-child td { border-bottom: 0; }

.rej { display: grid; grid-template-columns: 52px minmax(0, 1fr); gap: 10px; padding: 12px; border-bottom: 1px solid var(--line); }
.rej:last-child { border-bottom: 0; }
.rej .qt { text-decoration: line-through; text-decoration-color: var(--bad); color: var(--ink-2); }
.tag-bad { font: 500 11.5px var(--mono); color: var(--bad); }

[id^='s-'] { scroll-margin-top: 16px; }

@media (max-width: 860px) {
  .hide-m { display: none; }
  .tabs { position: sticky; top: 52px; z-index: 10; padding: 0 8px; }
  [id^='s-'], .h-row { scroll-margin-top: 104px; }
  .mobile-n { display: block; font: 11px/1.5 var(--mono); color: var(--ink-2); }
  .pick { flex-direction: column; min-height: 46px; gap: 2px; }
  .mx td.v { padding-block: 4px !important; }
  .tt .cv { display: none; }
  .tt tr.det td { padding-left: 12px; }
  .mx { min-width: 0; } .mx thead { display: none; }
  .mx tr { display: flex; flex-wrap: wrap; align-items: center; gap: 0 4px; padding: 12px; border-bottom: 1px solid var(--line); }
  .mx td { border: 0 !important; padding: 0; }
  .mx td.code { display: none; }
  .mx td.txt { flex: 0 0 100%; margin-bottom: 8px; }
  .mx td.iv { width: auto; }
  .mx td.v { width: auto; min-width: 0; margin-left: auto; text-align: right; padding-left: 0; }
  .mx tr.h-det { display: block; padding: 0 12px 14px; }
  .mx tr.h-det td { display: block; padding: 0; }
}
</style>

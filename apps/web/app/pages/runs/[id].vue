<script setup lang="ts">
const route = useRoute();
const id = route.params.id as string;
const { data: run, error, status, refresh } = await useAsyncData(`run-${id}`, () => api<RunReport>(`/runs/${id}`));

// Открытое исследование для сайдбара
const activeStudy = useState<string | null>('activeStudy');
watch(() => run.value?.study.id, (v) => { if (v) activeStudy.value = v; }, { immediate: true });

// Пока разбор идёт — опрашиваем раз в 2 с. Страницу можно закрыть: разбор идёт на сервере.
const active = computed(() => run.value?.status === 'queued' || run.value?.status === 'running');
let timer: ReturnType<typeof setInterval> | undefined;
watch(
  active,
  (on) => {
    clearInterval(timer);
    if (on) timer = setInterval(() => refresh(), 2000);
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
const needPassword = ref(false);
const password = ref(runPassword.get());
async function resume() {
  resuming.value = true;
  resumeError.value = '';
  try {
    await api(`/runs/${id}/resume`, { method: 'POST', headers: { 'x-run-password': password.value } });
    runPassword.set(password.value);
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
const ivList = (obs: ObservationView[]) => [...new Set(obs.map((o) => o.interview?.n).filter((n): n is number => !!n))].sort((a, b) => a - b);
const themeHas = (t: Theme, n: number) => (t.observations.some((o) => o.interview?.n === n) ? 'has' : 'none');
const ivWord = (n: number) => plural(n, ['интервью', 'интервью', 'интервью']);
const qUnit = (n: number) => plural(n, ['цитата', 'цитаты', 'цитат']);

// Коротко: абзац из счёта по гипотезам и самой широкой темы
const lede = computed(() => {
  const r = run.value;
  if (!r) return '';
  const parts: string[] = [];
  if (r.hypotheses.length) {
    const by = (v: Verdict) => r.hypotheses.filter((h) => h.verdict === v).length;
    const list = (['supported', 'refuted', 'mixed', 'no_data'] as Verdict[])
      .filter((v) => by(v))
      .map((v) => `${by(v)} ${VERDICT[v].text}`);
    parts.push(`Из ${r.hypotheses.length} ${plural(r.hypotheses.length, ['гипотезы', 'гипотез', 'гипотез'])}: ${list.join(', ')}.`);
    const mis = r.hypotheses.filter((h) => h.count.mismatch).length;
    if (mis) parts.push(`У ${mis} из них вердикт модели не сходится со счётом по цитатам, это отмечено.`);
  }
  const top = [...r.themes].sort((a, b) => b.respondentCount - a.respondentCount)[0];
  if (top) parts.push(`Самая широкая тема: «${top.title}» (${top.respondentCount} из ${interviewTotal.value} ${ivWord(interviewTotal.value)}).`);
  const sig = r.themes.filter((t) => t.isSignal).length;
  if (sig) parts.push(`${sig} ${plural(sig, ['тема', 'темы', 'тем'])} — сигнал: звучит меньше чем у трёх респондентов.`);
  return parts.join(' ');
});

// Гипотезы-аккордеоны: открыта первая и те, где вердикт расходится со счётом
const accState = ref<Record<string, boolean>>({});
const isOpen = (h: HypothesisView, i: number) => accState.value[h.code] ?? (i === 0 || h.count.mismatch);
const toggleAcc = (h: HypothesisView, i: number) => (accState.value[h.code] = !isOpen(h, i));
const themeState = ref<Record<string, boolean>>({});
const themeOpen = (t: Theme, i: number) => themeState.value[t.id] ?? i === 0;

const sections = computed(() => [
  { id: 's-sum', text: 'Сводка', n: '' },
  { id: 's-hyp', text: 'Гипотезы', n: run.value?.hypotheses.length ?? 0, show: !!run.value?.hypotheses.length },
  { id: 's-themes', text: 'Темы', n: run.value?.themes.length ?? 0, show: true },
  { id: 's-rej', text: 'Отброшено', n: run.value?.rejected.length ?? 0, show: !!run.value?.rejected.length },
  { id: 's-un', text: 'Не вошло', n: run.value?.unthemed.length ?? 0, show: !!run.value?.unthemed.length },
].filter((s) => s.show !== false));
const current = ref('s-sum');
function go(sec: string, hypCode?: string) {
  if (hypCode) accState.value[hypCode] = true;
  nextTick(() => document.getElementById(hypCode ? `hyp-${hypCode}` : sec)?.scrollIntoView({ block: 'start' }));
}
let io: IntersectionObserver | undefined;
function observeSections() {
  io?.disconnect();
  io = new IntersectionObserver(
    (es) => es.forEach((e) => e.isIntersecting && (current.value = e.target.id)),
    { rootMargin: '-10% 0px -80% 0px' },
  );
  sections.value.forEach((s) => { const el = document.getElementById(s.id); if (el) io!.observe(el); });
}
const ready = ref(false);
onMounted(() => (ready.value = true));
watch([hasReport, ready], async ([has, rd]) => {
  if (!has || !rd) return;
  await nextTick();
  observeSections();
  openFirst();
}, { immediate: true });
onUnmounted(() => io?.disconnect());

// Цитата → расшифровка рядом с отчётом. На широком экране при первом открытии показываем первую цитату, как в образце.
const opened = ref<ObservationView | null>(null);
const allObs = computed(() => {
  const r = run.value;
  if (!r) return [];
  return [...r.hypotheses.flatMap((h) => [...h.support, ...h.refute]), ...r.themes.flatMap((t) => t.observations), ...r.unthemed];
});
let autoOpened = false;
function openFirst() {
  if (autoOpened || !import.meta.client || window.innerWidth <= 1240) return;
  autoOpened = true;
  opened.value = allObs.value.find((o) => o.interview && o.turnIndex !== null) ?? null;
}
function openIv(n: number) {
  const o = allObs.value.find((x) => x.interview?.n === n && x.turnIndex !== null);
  if (o) opened.value = o;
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
      <AppBar :crumbs="[{ text: run?.study.title ?? '…', to: run ? `/studies/${run.study.id}` : undefined }, { text: hasReport ? 'Отчёт' : 'Разбор' }]">
        <NuxtLink v-if="run && !active" :to="`/studies/${run.study.id}`" class="btn hide-m">Новый разбор</NuxtLink>
        <button v-if="hasReport" class="btn primary" @click="exportMd">Экспорт .md</button>
      </AppBar>
      <nav v-if="hasReport" class="tabs" aria-label="Разделы отчёта">
        <a v-for="s in sections" :key="s.id" :href="`#${s.id}`" :class="{ on: current === s.id }" @click.prevent="go(s.id)">{{ s.text }}<span v-if="s.n !== ''" class="c">{{ s.n }}</span></a>
      </nav>

      <div class="scroll">
        <main class="content">
          <div v-if="status === 'pending' && !run" class="stack">
            <div class="skeleton" style="width: 45%; height: 32px" />
            <div v-for="i in 5" :key="i" class="skeleton" :style="{ width: `${85 - i * 9}%` }" />
          </div>

          <div v-else-if="error && !run" class="notice bad stack" style="--gap: 10px">
            <p>{{ errorText(error) }}</p>
            <div class="row">
              <button class="btn small" @click="refresh()">Повторить</button>
              <NuxtLink to="/" class="btn small">К списку</NuxtLink>
            </div>
          </div>

          <template v-else-if="run">
            <header id="s-sum" class="head">
              <h1>{{ run.study.title }}</h1>
              <p v-if="run.study.goal" class="goal">{{ run.study.goal }}</p>
              <div class="facts">
                <span :class="RUN_STATUS[run.status].cls">● {{ RUN_STATUS[run.status].text }}</span>
                <span>{{ dateTime(run.createdAt) }}</span>
                <template v-if="hasReport">
                  <span><b>{{ interviewTotal }}</b> {{ ivWord(interviewTotal) }}</span>
                  <span><b>{{ run.stats.exact + run.stats.fuzzy }}/{{ run.stats.observations }}</b> цитат найдены в расшифровках<template v-if="run.stats.fuzzy"> ({{ run.stats.fuzzy }} с мелкими расхождениями)</template></span>
                  <span><b>{{ run.stats.rejected }}</b> {{ plural(run.stats.rejected, ['отброшена', 'отброшены', 'отброшено']) }}</span>
                </template>
                <span v-if="run.status !== 'queued'">{{ run.model }}<template v-if="hasReport"> · {{ run.stats.llmCalls }} {{ plural(run.stats.llmCalls, ['вызов', 'вызова', 'вызовов']) }} · ${{ run.stats.costUsd.toFixed(2) }}</template><template v-if="duration"> · {{ duration }}</template></span>
              </div>
              <p v-if="hasReport && run.stats.llmFailedCalls" class="meta" style="margin-top: 6px">{{ run.stats.llmFailedCalls }} {{ plural(run.stats.llmFailedCalls, ['вызов', 'вызова', 'вызовов']) }} с ошибкой, повтор прошёл</p>
              <p v-if="error" class="field-error">Обновление не пришло: {{ errorText(error) }}. Пробую ещё раз.</p>
            </header>

            <!-- Идёт разбор -->
            <section v-if="active" class="block">
              <p class="muted" style="margin-bottom: 12px; max-width: 70ch">
                {{ run.status === 'queued' ? 'Разбор в очереди.' : 'Модель читает интервью, код сверяет каждую цитату с расшифровкой.' }}
                Страницу можно закрыть — разбор идёт на сервере.
              </p>
              <RunSteps :steps="run.steps" />
            </section>

            <!-- Ошибки: какой шаг упал и продолжение с этого места -->
            <section v-if="run.status === 'partial' || run.status === 'failed'" class="block notice stack" :class="run.status === 'failed' ? 'bad' : 'warn'" style="--gap: 12px">
              <p v-if="run.status === 'partial'">
                Отчёт собран без {{ failedSteps.length }} интервью: модель не ответила.
                Остальное ниже. Продолжение доделает только упавшее — готовое не пересчитывается и не оплачивается заново.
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
                <button class="btn" :disabled="resuming" @click="resume">{{ resuming ? 'Запускаю…' : 'Продолжить с упавшего шага' }}</button>
                <span v-if="resumeError" class="field-error" style="margin: 0">{{ resumeError }}</span>
              </div>
            </section>

            <template v-if="hasReport">
              <p v-if="lede" class="lede">{{ lede }}</p>

              <div v-if="run.hypotheses.length" class="block">
                <div class="block-h"><h2>Гипотезы × интервью</h2><span class="mono">кто высказался за и против — посчитано кодом по цитатам</span></div>
                <div class="frame">
                  <div class="xscroll">
                    <table class="mx">
                      <thead>
                        <tr>
                          <th /><th>Гипотеза</th>
                          <th v-for="n in nums" :key="n" class="iv" :title="titles[n]">И{{ n }}</th>
                          <th style="padding-left: 16px">Вердикт модели</th>
                        </tr>
                      </thead>
                      <tbody>
                        <tr v-for="h in run.hypotheses" :key="h.code" :style="{ '--n': nums.length }" @click="go('s-hyp', h.code)">
                          <td class="code">{{ h.code }}</td>
                          <td class="txt">{{ h.text }}<span class="sub">за {{ h.count.forN }} · против {{ h.count.againstN }} из {{ h.count.total }}</span></td>
                          <td v-for="n in nums" :key="n" class="iv"><IvCells :nums="[n]" :fn="(k) => side(h, k)" :titles="titles" /></td>
                          <td class="v">
                            <span class="badge" :class="`b-${h.verdict}`">{{ VERDICT_BADGE[h.verdict] }}</span>
                            <span v-if="h.count.mismatch" class="sub neq" title="Вердикт поставила модель, а счёт посчитан кодом по цитатам. Они не сходятся — перепроверьте вручную">≠ не сходится со счётом</span>
                          </td>
                        </tr>
                      </tbody>
                    </table>
                  </div>
                  <div class="legend">
                    <span><span class="mk-c for">+</span>за</span><span><span class="mk-c against">−</span>против</span><span><span class="mk-c both">±</span>и за, и против</span><span><span class="mk-c none">·</span>не говорили</span>
                  </div>
                </div>
              </div>

              <details class="block steps-d">
                <summary class="mono">шаги разбора</summary>
                <div style="margin-top: 10px"><RunSteps :steps="run.steps" /></div>
              </details>

              <div v-if="run.hypotheses.length" id="s-hyp" class="block">
                <div class="block-h"><h2>Гипотезы</h2><span class="mono">{{ run.hypotheses.length }}</span></div>
                <div v-for="(h, i) in run.hypotheses" :id="`hyp-${h.code}`" :key="h.code" class="acc" :class="{ open: isOpen(h, i) }">
                  <button class="acc-h" :aria-expanded="isOpen(h, i)" @click="toggleAcc(h, i)">
                    <span class="code">{{ h.code }}</span><span class="t">{{ h.text }}</span>
                    <span class="n">{{ h.count.forN }}/{{ h.count.total }} за · {{ h.count.againstN }}/{{ h.count.total }} против</span>
                    <span class="badge" :class="`b-${h.verdict}`">{{ VERDICT_BADGE[h.verdict] }}{{ h.count.mismatch ? ' ≠' : '' }}</span>
                    <svg class="chev" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M9 6l6 6-6 6" /></svg>
                  </button>
                  <div class="acc-b">
                    <div class="count">
                      <IvCells :nums="nums" :fn="(n) => side(h, n)" :titles="titles" />
                      <span>за — <b>{{ h.count.forN }} {{ ivWord(h.count.forN) }} из {{ h.count.total }}</b>, против — <b>{{ h.count.againstN }}</b></span>
                      <span class="mono">счёт кода</span>
                    </div>
                    <div v-if="h.count.mismatch" class="callout">
                      <span class="neq">≠</span>
                      <span><b>Вердикт расходится со счётом.</b> Модель: «{{ VERDICT[h.verdict].text }}», а по цитатам за — {{ h.count.forN }} из {{ h.count.total }} {{ ivWord(h.count.total) }}, против — {{ h.count.againstN }}. Проверьте цитаты «за» и «против».</span>
                    </div>
                    <p class="why">{{ h.rationale }}</p>
                    <div class="cols">
                      <div>
                        <div class="col-h"><span class="badge b-supported">За</span><span class="mono">{{ h.support.length }} {{ qUnit(h.support.length) }}<template v-if="h.support.length"> · И{{ ivList(h.support).join(', И') }}</template></span></div>
                        <QuoteList :obs="h.support" :active-id="opened?.id" @open="opened = $event" />
                      </div>
                      <div>
                        <div class="col-h"><span class="badge b-refuted">Против</span><span class="mono">{{ h.refute.length }} {{ qUnit(h.refute.length) }}<template v-if="h.refute.length"> · И{{ ivList(h.refute).join(', И') }}</template></span></div>
                        <QuoteList :obs="h.refute" :active-id="opened?.id" @open="opened = $event" />
                      </div>
                    </div>
                  </div>
                </div>
              </div>

              <div id="s-themes" class="block">
                <div class="block-h"><h2>Темы</h2><span class="mono">{{ run.themes.length }} · тема из 1–2 интервью — сигнал</span></div>
                <p v-if="!run.themes.length" class="muted">Темы не собраны.</p>
                <div v-else class="frame">
                  <table class="tt">
                    <template v-for="(t, i) in run.themes" :key="t.id">
                      <tr class="th-row" @click="themeState[t.id] = !themeOpen(t, i)">
                        <td class="no">{{ String(i + 1).padStart(2, '0') }}</td>
                        <td><span class="tl">{{ t.title }}</span><span v-if="t.isSignal" class="sig" title="Встречается меньше чем у трёх респондентов: стоит проверить на следующих интервью">сигнал</span></td>
                        <td class="cv"><IvCells :nums="nums" :fn="(n) => themeHas(t, n)" :titles="titles" /></td>
                        <td class="nq">{{ t.respondentCount }}/{{ interviewTotal }} · {{ t.observations.length }}</td>
                      </tr>
                      <tr v-if="themeOpen(t, i)" class="det">
                        <td colspan="4">
                          <p class="desc">{{ t.description }}</p>
                          <QuoteList :obs="t.observations" show-type :active-id="opened?.id" @open="opened = $event" />
                        </td>
                      </tr>
                    </template>
                  </table>
                </div>
              </div>

              <div v-if="run.rejected.length" id="s-rej" class="block">
                <div class="block-h"><h2>Отброшено проверкой</h2><span class="mono">{{ run.rejected.length }} · цитаты нет в расшифровке дословно, в выводы не попала</span></div>
                <div class="frame">
                  <div v-for="o in run.rejected" :key="o.id" class="rej">
                    <span class="mono">{{ o.interview ? `И${o.interview.n}` : '' }}</span>
                    <div>
                      <p class="qt">{{ o.quote }}</p>
                      <p style="margin-top: 4px"><span class="tag-bad">не найдена</span> <span class="mono">· {{ REJECT_REASON[o.quoteStatus] }}<template v-if="o.summary"> · модель записала: {{ o.summary }}</template></span></p>
                    </div>
                  </div>
                </div>
              </div>

              <div v-if="run.unthemed.length" id="s-un" class="block">
                <div class="block-h"><h2>Не вошло в темы</h2><span class="mono">{{ run.unthemed.length }}</span></div>
                <div class="frame" style="padding: 4px 12px">
                  <QuoteItem v-for="o in run.unthemed" :key="o.id" :o="o" show-type :active="opened?.id === o.id" @open="opened = $event" />
                </div>
              </div>
            </template>
          </template>
        </main>
      </div>
    </div>

    <TranscriptPanel v-if="opened" :o="opened" :interviews="interviews" @close="opened = null" @open-iv="openIv" />

    <!-- «В отчёте» в сайдбаре -->
    <Teleport v-if="ready && hasReport && run" to="#side-report">
      <div class="label nav-h">В отчёте</div>
      <nav class="nav" aria-label="В отчёте">
        <a v-for="h in run.hypotheses" :key="h.code" :href="`#hyp-${h.code}`" @click.prevent="go('s-hyp', h.code)">
          <span class="dot" :class="`b-${h.verdict}`" /><span class="t">{{ h.code }} · {{ h.text }}</span>
        </a>
        <a href="#s-themes" @click.prevent="go('s-themes')"><span class="t">Темы</span><span class="c">{{ run.themes.length }}</span></a>
        <a v-if="run.rejected.length" href="#s-rej" @click.prevent="go('s-rej')"><span class="t">Отброшено</span><span class="c">{{ run.rejected.length }}</span></a>
      </nav>
    </Teleport>
  </div>
</template>

<style scoped>
.runview { display: contents; }
@media (min-width: 1241px) {
  .runview { display: grid; grid-template-columns: minmax(0, 1fr); height: 100%; min-height: 0; min-width: 0; }
  .runview.pane-on { grid-template-columns: minmax(0, 1fr) 420px; }
}
@media (max-width: 1240px) { .runview { display: block; } }
.hide-m { }
.tabs { display: flex; gap: 2px; height: 40px; flex: none; align-items: stretch; padding: 0 20px; border-bottom: 1px solid var(--line); overflow-x: auto; scrollbar-width: none; background: var(--bg); }
.tabs a { display: flex; align-items: center; gap: 6px; padding: 0 10px; color: var(--ink-2); border-bottom: 2px solid transparent; margin-bottom: -1px; white-space: nowrap; }
.tabs a:hover { color: var(--ink); }
.tabs a.on { color: var(--ink); border-bottom-color: var(--ink); font-weight: 500; }
.tabs .c { font: 11.5px var(--mono); color: var(--ink-3); }

.facts { display: flex; flex-wrap: wrap; gap: 4px 0; margin-top: 14px; font: 12px/1.6 var(--mono); color: var(--ink-2); }
.facts > span + span::before { content: '·'; margin: 0 10px; color: var(--ink-3); }
.facts b { color: var(--ink); font-weight: 500; }
.lede { margin-top: 18px; max-width: 75ch; font-size: 15px; line-height: 1.55; }
.fails { margin: 0; padding-left: 18px; }
.steps-d { margin-top: 14px; }
.steps-d summary { cursor: pointer; }
.steps-d summary:hover { color: var(--ink); }

/* Матрица гипотеза × интервью */
.xscroll { overflow-x: auto; }
.mx { width: 100%; border-collapse: collapse; min-width: 600px; }
.mx th { font: 500 11px/1 var(--mono); text-transform: uppercase; letter-spacing: .06em; color: var(--ink-3); text-align: left; padding: 10px 12px; border-bottom: 1px solid var(--line); background: var(--bg); white-space: nowrap; }
.mx th.iv, .mx td.iv { text-align: center; width: 30px; padding-left: 0; padding-right: 0; }
.mx td.v { width: 170px; padding-left: 16px; }
.mx .sub { display: block; font: 12px var(--mono); color: var(--ink-3); margin-top: 3px; }
.mx td { padding: 11px 12px; border-bottom: 1px solid var(--line); vertical-align: middle; }
.mx tr:last-child td { border-bottom: 0; }
.mx tbody tr { cursor: pointer; } .mx tbody tr:hover td { background: var(--hover); }
.mx .code { font: 500 12px var(--mono); color: var(--ink-3); width: 40px; }
.mx td.iv :deep(.mk-c) { width: 22px; height: 22px; font-size: 13px; }
.neq { font: 12px var(--mono); color: var(--warn); }
.legend { display: flex; flex-wrap: wrap; gap: 6px 16px; padding: 10px 12px; border-top: 1px solid var(--line); font: 12px var(--mono); color: var(--ink-3); background: var(--bg); }
.legend span { display: inline-flex; align-items: center; gap: 6px; }
.legend .mk-c { width: 18px; height: 18px; font-size: 11px; }

/* Гипотезы: строки-аккордеоны */
.acc { border: 1px solid var(--line); border-radius: 6px; background: var(--card); scroll-margin-top: 12px; }
.acc + .acc { margin-top: 8px; }
.acc-h { display: grid; grid-template-columns: 40px minmax(0, 1fr) auto auto 20px; gap: 12px; align-items: center; width: 100%; padding: 12px 14px; }
.acc-h:hover { background: var(--hover); }
.acc-h .code { font: 500 12px var(--mono); color: var(--ink-3); }
.acc-h .t { font-weight: 550; font-size: 14.5px; line-height: 1.4; }
.acc-h .n { font: 12px var(--mono); color: var(--ink-2); white-space: nowrap; }
.chev { transition: transform .15s; color: var(--ink-3); }
.acc.open .chev { transform: rotate(90deg); }
.acc-b { display: none; padding: 4px 14px 16px 66px; border-top: 1px solid var(--line); }
.acc.open .acc-b { display: block; }
.why { margin-top: 12px; max-width: 75ch; }
.callout { margin-top: 12px; display: flex; gap: 10px; padding: 10px 12px; border-radius: 4px; background: var(--warn-soft); font-size: 13.5px; }
.callout b { color: var(--warn); }
.callout .neq { font-size: 15px; line-height: 1.3; }
.count { margin-top: 12px; display: flex; flex-wrap: wrap; align-items: center; gap: 8px 14px; font-size: 13.5px; }
.cols { display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 1fr); gap: 20px; margin-top: 16px; }
.col-h { display: flex; align-items: center; flex-wrap: wrap; gap: 8px; padding-bottom: 6px; border-bottom: 1px solid var(--line); margin-bottom: 4px; }

/* Темы — таблица */
.tt { width: 100%; border-collapse: collapse; }
.tt td { border-bottom: 1px solid var(--line); padding: 12px; vertical-align: top; }
.tt tr.th-row { cursor: pointer; } .tt tr.th-row:hover td { background: var(--hover); }
.tt .no { font: 12px/1.9 var(--mono); color: var(--ink-3); width: 36px; }
.tt .tl { font-weight: 550; line-height: 1.4; }
.tt .cv { width: 1%; white-space: nowrap; }
.tt .cv :deep(.mk-c) { width: 16px; height: 16px; border-radius: 2px; font-size: 0; }
.tt .cv :deep(.mk-c.none) { box-shadow: inset 0 0 0 1px var(--line-2); }
.tt .nq { font: 12px/1.9 var(--mono); color: var(--ink-2); width: 74px; text-align: right; white-space: nowrap; }
.sig { font: 500 11px/1 var(--mono); color: var(--sel); border: 1px solid var(--sel); border-radius: 3px; padding: 3px 6px; margin-left: 8px; vertical-align: 1px; white-space: nowrap; }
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
  [id^='s-'], .acc { scroll-margin-top: 104px; }
  .acc-h { grid-template-columns: 30px minmax(0, 1fr) 16px; gap: 6px 10px; }
  .acc-h .badge, .acc-h .n { grid-column: 2; justify-self: start; }
  .acc-h .chev { grid-row: 1; grid-column: 3; }
  .acc-b { padding: 4px 14px 16px 14px; }
  .cols { grid-template-columns: 1fr; }
  .tt .cv { display: none; }
  .tt tr.det td { padding-left: 12px; }
  .mx { min-width: 0; } .mx thead { display: none; }
  .mx tr { display: flex; flex-wrap: wrap; align-items: center; gap: 0 4px; padding: 12px; border-bottom: 1px solid var(--line); }
  .mx td { border: 0 !important; padding: 0; }
  .mx td.code { display: none; }
  .mx td.txt { flex: 0 0 100%; margin-bottom: 8px; }
  .mx td.iv { width: auto; }
  .mx td.v { width: auto; margin-left: auto; text-align: right; padding-left: 0; }
}
</style>

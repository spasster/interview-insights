<script setup lang="ts">
const route = useRoute();
const id = route.params.id as string;
const { data: run, error, status, refresh } = await useAsyncData(`run-${id}`, () => api<RunReport>(`/runs/${id}`));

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

const hasReport = computed(() => !!run.value && (run.value.status === 'done' || run.value.status === 'partial'));
const failedSteps = computed(() => run.value?.steps.filter((s) => s.status === 'failed') ?? []);
const interviewTotal = computed(() => run.value?.steps.filter((s) => s.name.startsWith('extract:')).length ?? 0);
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

// Цитата → расшифровка
const opened = ref<ObservationView | null>(null);
const expanded = ref<Record<string, boolean>>({});
const QUOTES_SHOWN = 4;

function exportMd() {
  if (!run.value) return;
  const date = new Date(run.value.createdAt).toISOString().slice(0, 10);
  download(`${run.value.study.title.replace(/[^\p{L}\p{N}]+/gu, '-')}-${date}.md`, reportMarkdown(run.value));
}
</script>

<template>
  <main class="page">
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
      <section class="stack" style="--gap: 10px">
        <NuxtLink :to="`/studies/${run.study.id}`" class="meta">← {{ run.study.title }}</NuxtLink>
        <div class="row" style="align-items: flex-end">
          <h1>{{ hasReport ? 'Отчёт' : 'Разбор' }}</h1>
          <span class="spacer" />
          <button v-if="hasReport" class="btn primary" @click="exportMd">Скачать Markdown</button>
        </div>
        <p class="meta">
          <span :class="RUN_STATUS[run.status].cls">{{ RUN_STATUS[run.status].text }}</span>
          · {{ dateTime(run.createdAt) }}<template v-if="run.status !== 'queued'"> · {{ run.model }}</template><template v-if="duration"> · {{ duration }}</template>
        </p>
        <p v-if="error" class="field-error">Обновление не пришло: {{ errorText(error) }}. Пробую ещё раз.</p>
      </section>

      <!-- Идёт разбор -->
      <section v-if="active" class="stack" style="--gap: 14px">
        <p class="lead">
          {{ run.status === 'queued' ? 'Разбор в очереди.' : 'Модель читает интервью, код сверяет каждую цитату с расшифровкой.' }}
          Страницу можно закрыть — разбор идёт на сервере.
        </p>
        <RunSteps :steps="run.steps" />
      </section>

      <!-- Ошибки: какой шаг упал и продолжение с этого места -->
      <section v-if="run.status === 'partial' || run.status === 'failed'" class="notice stack" :class="run.status === 'failed' ? 'bad' : 'warn'" style="--gap: 12px">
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
        <section class="stack" style="--gap: 8px">
          <p>
            Модель нашла {{ run.stats.observations }} {{ plural(run.stats.observations, ['цитату', 'цитаты', 'цитат']) }}.
            <strong>{{ run.stats.exact + run.stats.fuzzy }}</strong> есть в расшифровках<template v-if="run.stats.fuzzy"> ({{ run.stats.fuzzy }} с мелкими расхождениями)</template>,
            <strong>{{ run.stats.rejected }}</strong> {{ plural(run.stats.rejected, ['отброшена', 'отброшены', 'отброшено']) }} проверкой.
          </p>
          <p class="meta">
            в этом разборе: {{ run.stats.llmCalls }} {{ plural(run.stats.llmCalls, ['вызов', 'вызова', 'вызовов']) }} модели<template v-if="run.stats.llmFailedCalls">, {{ run.stats.llmFailedCalls }} с ошибкой и повтором</template>
            · {{ Math.round((run.stats.inputTokens + run.stats.outputTokens) / 1000) }}k токенов · ${{ run.stats.costUsd.toFixed(2) }}
            <template v-if="run.stats.llmCalls < interviewTotal + 2"> · часть ответов из кеша</template>
          </p>
          <details>
            <summary class="meta">шаги разбора</summary>
            <div style="margin-top: 10px"><RunSteps :steps="run.steps" /></div>
          </details>
        </section>

        <section v-if="run.hypotheses.length" class="stack" style="--gap: 20px">
          <h2>Гипотезы</h2>
          <article v-for="h in run.hypotheses" :key="h.code" class="stack" style="--gap: 10px">
            <h3><span class="meta">{{ h.code }}</span> {{ h.text }}</h3>
            <p><strong :class="VERDICT[h.verdict].cls">{{ VERDICT[h.verdict].text }}.</strong> {{ h.rationale }}</p>
            <div v-if="h.support.length" class="stack" style="--gap: 10px">
              <p class="meta">за</p>
              <QuoteItem v-for="o in h.support" :key="o.id" :o="o" @open="opened = $event" />
            </div>
            <div v-if="h.refute.length" class="stack" style="--gap: 10px">
              <p class="meta">против</p>
              <QuoteItem v-for="o in h.refute" :key="o.id" :o="o" @open="opened = $event" />
            </div>
          </article>
        </section>

        <section class="stack" style="--gap: 20px">
          <h2>Темы</h2>
          <p v-if="!run.themes.length" class="muted">Темы не собраны.</p>
          <article v-for="t in run.themes" :key="t.id" class="stack" style="--gap: 10px">
            <h3>{{ t.title }}</h3>
            <p class="meta">
              {{ t.respondentCount }} из {{ interviewTotal }} интервью
              <template v-if="t.isSignal"> · <span class="st-accent" title="Встречается меньше чем у трёх респондентов: стоит проверить на следующих интервью">сигнал</span></template>
            </p>
            <p>{{ t.description }}</p>
            <QuoteItem
              v-for="o in expanded[t.id] ? spread(t.observations) : spread(t.observations).slice(0, QUOTES_SHOWN)"
              :key="o.id"
              :o="o"
              show-type
              @open="opened = $event"
            />
            <button v-if="t.observations.length > QUOTES_SHOWN" class="link meta" style="align-self: flex-start" @click="expanded[t.id] = !expanded[t.id]">
              {{ expanded[t.id] ? 'свернуть' : `ещё ${t.observations.length - QUOTES_SHOWN}` }}
            </button>
          </article>
        </section>

        <section v-if="run.rejected.length" class="stack" style="--gap: 12px">
          <h2>Отброшено проверкой</h2>
          <p class="muted">
            Этих цитат нет в расшифровках дословно — модель их пересказала или склеила. В темы и вердикты они не попали.
          </p>
          <div v-for="o in run.rejected" :key="o.id" class="stack" style="--gap: 4px">
            <p class="rejected">«{{ o.quote }}»</p>
            <p class="meta">
              {{ o.interview ? `И${o.interview.n}` : '' }} · {{ REJECT_REASON[o.quoteStatus] }}
            </p>
          </div>
        </section>

        <section v-if="run.unthemed.length">
          <details>
            <summary><h2 style="display: inline">Не вошло в темы</h2> <span class="meta">{{ run.unthemed.length }}</span></summary>
            <div class="stack" style="--gap: 12px; margin-top: 16px">
              <QuoteItem v-for="o in run.unthemed" :key="o.id" :o="o" show-type @open="opened = $event" />
            </div>
          </details>
        </section>
      </template>
    </template>

    <TranscriptPanel v-if="opened" :o="opened" @close="opened = null" />
  </main>
</template>

<style scoped>
.fails { margin: 0; padding-left: 18px; }
.rejected { font-family: var(--serif); text-decoration: line-through; text-decoration-color: var(--bad); color: var(--muted); }
article + article { padding-top: 20px; border-top: 1px solid var(--line); }
</style>

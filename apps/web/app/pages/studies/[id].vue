<script setup lang="ts">
const route = useRoute();
const id = route.params.id as string;
const { data: study, error, status, refresh } = await useAsyncData(`study-${id}`, () => api<Study>(`/studies/${id}`), {
  deep: true, // интервьюера меняем прямо в данных
});

const confirmDelete = ref<string | null>(null);
const rowError = ref<Record<string, string>>({});

async function setInterviewer(i: InterviewSummary, speaker: string) {
  const prev = i.interviewer;
  i.interviewer = speaker;
  try {
    await api(`/interviews/${i.id}`, { method: 'PATCH', body: { interviewer: speaker } });
    delete rowError.value[i.id];
  } catch (e) {
    i.interviewer = prev;
    rowError.value[i.id] = errorText(e);
  }
}

async function removeInterview(i: InterviewSummary) {
  try {
    await api(`/interviews/${i.id}`, { method: 'DELETE' });
    confirmDelete.value = null;
    await refresh();
  } catch (e) {
    rowError.value[i.id] = errorText(e);
  }
}

// Запуск разбора. На публичном демо новый прогон закрыт паролем (403) — тогда показываем поле.
const starting = ref(false);
const startError = ref('');
const needPassword = ref(false);
const password = ref(runPassword.get());

async function start() {
  starting.value = true;
  startError.value = '';
  try {
    const run = await api<{ id: string }>(`/studies/${id}/runs`, { method: 'POST', headers: { 'x-run-password': password.value } });
    runPassword.set(password.value);
    await navigateTo(`/runs/${run.id}`);
  } catch (e) {
    const err = e as { statusCode?: number; data?: { runId?: string } };
    if (err.statusCode === 409 && err.data?.runId) return navigateTo(`/runs/${err.data.runId}`);
    if (err.statusCode === 403) needPassword.value = true;
    startError.value = errorText(e);
  } finally {
    starting.value = false;
  }
}

const count = computed(() => study.value?.interviews.length ?? 0);
const minutes = (s: number | null) => (s ? `${Math.round(s / 60)} мин` : null);
</script>

<template>
  <main class="page">
    <div v-if="status === 'pending' && !study" class="stack">
      <div class="skeleton" style="width: 40%; height: 32px" />
      <div class="skeleton" style="width: 80%" />
      <div class="skeleton" style="width: 60%" />
    </div>

    <div v-else-if="error && !study" class="notice bad stack" style="--gap: 10px">
      <p>{{ errorText(error) }}</p>
      <div class="row">
        <button class="btn small" @click="refresh()">Повторить</button>
        <NuxtLink to="/" class="btn small">К списку</NuxtLink>
      </div>
    </div>

    <template v-else-if="study">
      <section class="stack" style="--gap: 12px">
        <NuxtLink to="/" class="meta">← исследования</NuxtLink>
        <h1>{{ study.title }}</h1>
        <p v-if="study.goal" class="lead">{{ study.goal }}</p>
        <ol v-if="study.hypotheses.length" class="hyps">
          <li v-for="h in study.hypotheses" :key="h.id"><span class="meta">{{ h.code }}</span> {{ h.text }}</li>
        </ol>
      </section>

      <section class="stack" style="--gap: 16px">
        <h2>Расшифровки <span class="meta">{{ count }} из 10</span></h2>

        <ul v-if="count" class="list">
          <li v-for="(i, n) in study.interviews" :key="i.id" class="stack" style="--gap: 8px">
            <div class="row" style="align-items: baseline">
              <span class="meta">И{{ n + 1 }}</span>
              <strong>{{ i.title || i.filename }}</strong>
              <span class="spacer" />
              <template v-if="confirmDelete === i.id">
                <span class="meta">удалить?</span>
                <button class="link" @click="removeInterview(i)">да</button>
                <button class="link" @click="confirmDelete = null">нет</button>
              </template>
              <button v-else class="link meta" @click="confirmDelete = i.id">удалить</button>
            </div>
            <p class="meta">
              {{ [i.filename, `${i.turnCount} реплик`, minutes(i.durationSec), piiLine(i.pii)].filter(Boolean).join(' · ') }}
            </p>
            <div class="interviewer">
              <span>Интервьюер:</span>
              <select :value="i.interviewer" :aria-label="`Интервьюер в ${i.filename}`" @change="setInterviewer(i, ($event.target as HTMLSelectElement).value)">
                <option v-for="sp in i.speakers" :key="sp" :value="sp">{{ sp }}</option>
              </select>
              <span class="muted sample">«{{ i.samples[i.interviewer] }}»</span>
            </div>
            <p v-if="rowError[i.id]" class="field-error">{{ rowError[i.id] }}</p>
          </li>
        </ul>
        <p v-if="count" class="hint">
          Интервьюера сервис определяет сам — по вопросам. Если ошибся, поменяйте: его слова не попадают в цитаты.
        </p>

        <UploadZone :study-id="study.id" :slots="10 - count" @uploaded="refresh()" />
      </section>

      <section class="stack" style="--gap: 14px">
        <div v-if="needPassword" style="max-width: 320px">
          <label for="pw">Пароль для запуска</label>
          <input id="pw" v-model="password" type="password" autocomplete="off" @keydown.enter="start" />
          <p class="hint">На демо разбор тратит кредиты API, поэтому запуск по паролю. Готовые отчёты открыты.</p>
        </div>
        <div class="row">
          <button class="btn primary" :disabled="!count || starting" @click="start">
            {{ starting ? 'Запускаю…' : count ? `Разобрать ${count} ${plural(count, ['интервью', 'интервью', 'интервью'])}` : 'Сначала загрузите расшифровки' }}
          </button>
          <span v-if="count && count < 3" class="muted">Темы надёжнее от 3 интервью</span>
        </div>
        <p v-if="startError" class="field-error">{{ startError }}</p>
      </section>

      <section v-if="study.runs.length" class="stack" style="--gap: 12px">
        <h2>Разборы</h2>
        <ul class="list">
          <li v-for="r in study.runs" :key="r.id">
            <NuxtLink :to="`/runs/${r.id}`" class="row run">
              <span>{{ dateTime(r.createdAt) }}</span>
              <span :class="RUN_STATUS[r.status].cls" class="meta">{{ RUN_STATUS[r.status].text }}</span>
              <span class="spacer" />
              <span class="meta">открыть →</span>
            </NuxtLink>
          </li>
        </ul>
      </section>
    </template>
  </main>
</template>

<style scoped>
.hyps { margin: 4px 0 0; padding: 0; list-style: none; display: grid; gap: 4px; }
.interviewer { display: flex; gap: 10px; align-items: baseline; flex-wrap: wrap; font-size: 15px; }
.sample { font-size: 14px; flex: 1 1 260px; }
.run { text-decoration: none; }
.run:hover .meta:last-child { color: var(--accent); }
</style>

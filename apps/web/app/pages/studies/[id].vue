<script setup lang="ts">
const route = useRoute();
const id = route.params.id as string;
const { data: study, error, status, refresh } = await useAsyncData(`study-${id}`, () => api<Study>(`/studies/${id}`), {
  deep: true, // интервьюера меняем прямо в данных
});

const activeStudy = useState<string | null>('activeStudy');
activeStudy.value = id;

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
  <div class="view">
    <AppBar :crumbs="[{ text: 'Исследования', to: '/' }, { text: study?.title ?? '…' }]">
      <button v-if="study" class="btn primary" :disabled="!count || starting" @click="start">
        {{ starting ? 'Запускаю…' : 'Запустить разбор' }}
      </button>
    </AppBar>
    <div class="scroll">
      <main class="content">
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
          <header class="head">
            <h1>{{ study.title }}</h1>
            <p v-if="study.goal" class="goal">{{ study.goal }}</p>
          </header>

          <!-- Запуск: пароль, ошибка и подсказка про число интервью. Кнопка — в верхней полосе -->
          <div v-if="needPassword || startError || (count > 0 && count < 3) || !count" class="block stack" style="--gap: 10px">
            <div v-if="needPassword" style="max-width: 320px">
              <label for="pw">Пароль для запуска</label>
              <input id="pw" v-model="password" type="password" autocomplete="off" @keydown.enter="start" />
              <p class="hint">На демо разбор тратит кредиты API, поэтому запуск по паролю. Готовые отчёты открыты.</p>
            </div>
            <div v-if="startError" class="notice bad">{{ startError }}</div>
            <p v-if="!count" class="muted">Чтобы запустить разбор, сначала загрузите расшифровки.</p>
            <p v-else-if="count < 3" class="muted">Темы надёжнее от 3 интервью.</p>
          </div>

          <div v-if="study.hypotheses.length" class="block">
            <div class="block-h"><h2>Гипотезы</h2><span class="mono">{{ study.hypotheses.length }}</span></div>
            <ol class="lst hyps">
              <li v-for="h in study.hypotheses" :key="h.id"><span class="mono">{{ h.code }}</span> {{ h.text }}</li>
            </ol>
          </div>

          <div class="block">
            <div class="block-h"><h2>Расшифровки</h2><span class="mono">{{ count }} из 10</span></div>

            <ul v-if="count" class="lst">
              <li v-for="(i, n) in study.interviews" :key="i.id" class="iv">
                <div class="row" style="align-items: baseline; flex-wrap: nowrap">
                  <span class="mono">И{{ n + 1 }}</span>
                  <strong class="ttl">{{ i.title || i.filename }}</strong>
                  <span class="spacer" />
                  <template v-if="confirmDelete === i.id">
                    <span class="mono">удалить?</span>
                    <button class="link meta" @click="removeInterview(i)">да</button>
                    <button class="link meta" @click="confirmDelete = null">нет</button>
                  </template>
                  <button v-else class="link meta" @click="confirmDelete = i.id">удалить</button>
                </div>
                <p class="mono">
                  {{ [i.filename, `${i.turnCount} реплик`, minutes(i.durationSec), piiLine(i.pii)].filter(Boolean).join(' · ') }}
                </p>
                <div class="interviewer">
                  <span class="muted">Интервьюер:</span>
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

            <div style="margin-top: 12px"><UploadZone :study-id="study.id" :slots="10 - count" @uploaded="refresh()" /></div>
          </div>

          <div v-if="study.runs.length" class="block">
            <div class="block-h"><h2>Разборы</h2><span class="mono">{{ study.runs.length }}</span></div>
            <ul class="lst">
              <li v-for="r in study.runs" :key="r.id" style="padding: 0">
                <NuxtLink :to="`/runs/${r.id}`" class="row run">
                  <span>{{ dateTime(r.createdAt) }}</span>
                  <span class="mono" :class="RUN_STATUS[r.status].cls">{{ RUN_STATUS[r.status].text }}</span>
                  <span class="spacer" />
                  <span class="mono go">открыть →</span>
                </NuxtLink>
              </li>
            </ul>
          </div>
        </template>
      </main>
    </div>
  </div>
</template>

<style scoped>
.hyps li { padding: 10px 14px; }
.hyps .mono { margin-right: 6px; }
.iv { display: grid; gap: 4px; }
.iv > * { min-width: 0; }
.iv .mono { overflow-wrap: anywhere; }
.ttl { font-weight: 550; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.interviewer { display: flex; gap: 10px; align-items: baseline; flex-wrap: wrap; font-size: 13.5px; margin-top: 2px; }
.sample { font-size: 13px; flex: 1 1 260px; }
.run { padding: 10px 14px; flex-wrap: nowrap; gap: 12px; }
.run:hover { background: var(--hover); }
.run:hover .go { color: var(--ink); }
</style>

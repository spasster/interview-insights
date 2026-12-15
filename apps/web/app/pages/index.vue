<script setup lang="ts">
// Не блокируем рендер ожиданием: пока список едет, показываем скелетоны
const { data: all, error, status, refresh } = useAsyncData('studies', () => api<StudyListItem[]>('/studies'), { lazy: true });
// Только демо и исследования, созданные в этом браузере (см. myStudies)
const access = useCapabilities();
const studies = computed(() => visibleStudies(all.value));
const demo = computed(() => studies.value?.find((s) => s.isDemo));
const demoTo = computed(() => (demo.value ? (demo.value.lastRun ? `/runs/${demo.value.lastRun.id}` : `/studies/${demo.value.id}`) : '/'));
const activeStudy = useState<string | null>('activeStudy');
activeStudy.value = null;
const mark = (s: RunStatus) => (s === 'done' ? '●' : s === 'failed' ? '✕' : '◐');
</script>

<template>
  <div class="view">
    <AppBar :crumbs="[{ text: 'Исследования' }]" />
    <div class="scroll">
      <main class="content narrow">
        <header class="head">
          <h1 class="value">Какие гипотезы подтверждают интервью?</h1>
          <p class="goal">Сравните аргументы за и против. Сервис сверяет каждую цитату с расшифровкой. Нажмите на фразу, чтобы увидеть весь разговор.</p>
          <ol v-if="!access?.demoOnly" class="steps">
            <li><span class="mono">1</span>Создайте исследование</li>
            <li><span class="mono">2</span>Загрузите 3–10 расшифровок</li>
            <li><span class="mono">3</span>Откройте отчёт</li>
          </ol>
          <div class="row" style="margin-top: 18px">
            <NuxtLink v-if="demo" :to="demoTo" class="btn primary">Открыть демо-отчёт</NuxtLink>
            <NuxtLink v-if="!access?.demoOnly" to="/studies/new" class="btn" :class="{ primary: !demo }">Новое исследование</NuxtLink>
          </div>
          <p v-if="demo" class="hint">{{ demo.interviewCount }} синтетических интервью · отчёт уже готов</p>
          <RunAvailability />
        </header>

        <div v-if="status === 'pending' && !all" class="block stack" style="--gap: 10px">
          <div v-for="i in 3" :key="i" class="skeleton" :style="{ width: `${70 - i * 12}%`, height: '20px' }" />
        </div>

        <div v-else-if="error && !all" class="block notice bad stack" style="--gap: 10px">
          <p>Не удалось загрузить список: {{ errorText(error) }}</p>
          <button class="btn small" @click="refresh()">Повторить</button>
        </div>

        <p v-else-if="!studies?.length" class="block muted">Пока ни одного исследования.</p>

        <ul v-else class="lst block">
          <li v-for="s in studies" :key="s.id" class="row-item">
            <NuxtLink :to="s.isDemo && s.lastRun ? `/runs/${s.lastRun.id}` : `/studies/${s.id}`" class="item">
              <span class="tl">{{ s.title }}<span v-if="s.isDemo" class="sig">пример</span></span>
              <span v-if="s.lastRun" class="st" :class="RUN_STATUS[s.lastRun.status].cls">{{ mark(s.lastRun.status) }} {{ RUN_STATUS[s.lastRun.status].text }}</span>
              <span v-else class="st muted">○ нет разбора</span>
              <span v-if="s.goal" class="muted g">{{ s.goal }}</span>
              <span class="mono g">
                {{ s.interviewCount }} {{ plural(s.interviewCount, ['интервью', 'интервью', 'интервью']) }}<template v-if="s.lastRun"> · разбор {{ dateTime(s.lastRun.createdAt) }}</template>
              </span>
            </NuxtLink>
          </li>
        </ul>

        <div v-if="demo && !access?.demoOnly" class="block">
          <div class="block-h"><h2>Попробовать на примере</h2></div>
          <p class="muted">Скопируйте бриф и расшифровки Disco. Проверьте роли участников и запустите свой разбор{{ access?.runMode === 'unconfigured' ? ' после подключения модели' : '' }}.</p>
          <CopyDemo :study-id="demo.id" style="margin-top: 12px" />
        </div>
      </main>
    </div>
  </div>
</template>

<style scoped>
.value { font-size: 19px; line-height: 1.4; font-weight: 600; letter-spacing: -.005em; max-width: 56ch; }
.steps { list-style: none; margin: 14px 0 0; padding: 0; display: flex; flex-wrap: wrap; gap: 6px 22px; color: var(--ink-2); font-size: 13.5px; }
.steps li { display: flex; gap: 8px; align-items: baseline; }
.lst > li { padding: 0; }
.item { display: grid; grid-template-columns: minmax(0, 1fr) auto; gap: 2px 12px; padding: 12px 14px; }
.item:hover { background: var(--hover); }
.tl { font-weight: 550; }
.st { font: 12px var(--mono); white-space: nowrap; }
.g { grid-column: 1 / -1; font-size: 13px; }
.g.muted { display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; }
.sig { font: 500 11px/1 var(--mono); color: var(--ink-3); border: 1px solid var(--line-2); border-radius: 3px; padding: 3px 6px; margin-left: 8px; vertical-align: 1px; }
</style>

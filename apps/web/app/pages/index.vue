<script setup lang="ts">
const { data: studies, error, status, refresh } = await useAsyncData('studies', () => api<StudyListItem[]>('/studies'));
const demo = computed(() => studies.value?.find((s) => s.isDemo));
const activeStudy = useState<string | null>('activeStudy');
activeStudy.value = null;
const mark = (s: RunStatus) => (s === 'done' ? '●' : s === 'failed' ? '✕' : '◐');
</script>

<template>
  <div class="view">
    <AppBar :crumbs="[{ text: 'Исследования' }]">
      <NuxtLink v-if="studies?.length" to="/studies/new" class="btn primary">Новое исследование</NuxtLink>
    </AppBar>
    <div class="scroll">
      <main class="content narrow">
        <header class="head"><h1>Исследования</h1></header>

        <div v-if="status === 'pending' && !studies" class="block stack" style="--gap: 10px">
          <div v-for="i in 3" :key="i" class="skeleton" :style="{ width: `${70 - i * 12}%`, height: '20px' }" />
        </div>

        <div v-else-if="error" class="block notice bad stack" style="--gap: 10px">
          <p>Не удалось загрузить список: {{ errorText(error) }}</p>
          <button class="btn small" @click="refresh()">Повторить</button>
        </div>

        <div v-else-if="!studies?.length" class="block stack" style="--gap: 18px">
          <h2 style="font-size: 18px">Пока ни одного исследования</h2>
          <p class="muted" style="max-width: 62ch">
            Загрузите 3–10 расшифровок интервью (.txt, .vtt, .docx) и гипотезы. Сервис соберёт темы и проверит гипотезы, а каждую
            цитату сверит с расшифровкой: выдуманная в отчёт не попадёт. Имена и телефоны скрываются до отправки в модель.
          </p>
          <div class="row">
            <NuxtLink to="/studies/new" class="btn primary">Создать исследование</NuxtLink>
          </div>
        </div>

        <template v-else>
          <p v-if="demo" class="muted" style="margin-top: 6px">
            Хотите сначала посмотреть на результат —
            <NuxtLink :to="demo.lastRun ? `/runs/${demo.lastRun.id}` : `/studies/${demo.id}`" class="link">откройте пример</NuxtLink>.
          </p>
          <ul class="lst block">
            <li v-for="s in studies" :key="s.id" class="row-item">
              <NuxtLink :to="`/studies/${s.id}`" class="item">
                <span class="tl">{{ s.title }}<span v-if="s.isDemo" class="sig">пример</span></span>
                <span v-if="s.lastRun" class="st" :class="RUN_STATUS[s.lastRun.status].cls">{{ mark(s.lastRun.status) }} {{ RUN_STATUS[s.lastRun.status].text }}</span>
                <span v-else class="st">○ нет разбора</span>
                <span v-if="s.goal" class="muted g">{{ s.goal }}</span>
                <span class="mono g">
                  {{ s.interviewCount }} {{ plural(s.interviewCount, ['интервью', 'интервью', 'интервью']) }}<template v-if="s.lastRun"> · разбор {{ dateTime(s.lastRun.createdAt) }}</template>
                </span>
              </NuxtLink>
            </li>
          </ul>
        </template>
      </main>
    </div>
  </div>
</template>

<style scoped>
.lst > li { padding: 0; }
.item { display: grid; grid-template-columns: minmax(0, 1fr) auto; gap: 2px 12px; padding: 12px 14px; }
.item:hover { background: var(--hover); }
.tl { font-weight: 550; }
.st { font: 12px var(--mono); white-space: nowrap; color: var(--ink-3); }
.g { grid-column: 1 / -1; font-size: 13px; }
.g.muted { display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; }
.sig { font: 500 11px/1 var(--mono); color: var(--ink-3); border: 1px solid var(--line-2); border-radius: 3px; padding: 3px 6px; margin-left: 8px; vertical-align: 1px; }
</style>

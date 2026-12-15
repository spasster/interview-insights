<script setup lang="ts">
// Сайдбар: список исследований из GET /studies; у открытого — ссылки на отчёт и на интервью.
const route = useRoute();
const { data: access, error: accessError, refresh: retryAccess } = useAsyncData('capabilities', () => api<Capabilities>('/capabilities'));
const { data: all, error, refresh } = useAsyncData('studies', () => api<StudyListItem[]>('/studies'), { lazy: true });
// Только демо и исследования, созданные в этом браузере (см. myStudies)
const studies = computed(() => visibleStudies(all.value));
// Открытое исследование ставят страницы исследования и отчёта
const activeStudy = useState<string | null>('activeStudy', () => null);
// Список меняется при загрузке и удалении интервью, при новом исследовании: обновляем при каждом переходе
watch(() => route.path, () => refresh());
const lastReport = (s: StudyListItem) => (s.lastRun && ['done', 'partial'].includes(s.lastRun.status) ? s.lastRun : null);
</script>

<template>
  <div class="app">
    <NuxtLoadingIndicator color="var(--sel)" :height="2" />
    <aside class="side">
      <NuxtLink to="/" class="logo"><span class="mk">ii</span>Interview Insights</NuxtLink>
      <div class="label nav-h">Исследования</div>
      <nav class="nav" aria-label="Исследования">
        <template v-for="s in studies ?? []" :key="s.id">
          <NuxtLink :to="`/studies/${s.id}`" :title="`${s.title}: ${s.interviewCount} ${plural(s.interviewCount, ['интервью', 'интервью', 'интервью'])}`">
            <span class="t">{{ s.title }}</span><span class="c" title="Интервью в исследовании">{{ s.interviewCount }}</span>
          </NuxtLink>
          <!-- У открытого исследования — две его страницы: что загружено и что получилось -->
          <template v-if="activeStudy === s.id">
            <NuxtLink :to="`/studies/${s.id}`" class="sub" :class="{ on: route.path.startsWith('/studies/') }" title="Гипотезы, расшифровки, запуск разбора">
              <span class="t">Гипотезы и файлы</span>
            </NuxtLink>
            <NuxtLink v-if="lastReport(s)" :to="`/runs/${lastReport(s)!.id}`" class="sub" :class="{ on: route.params.id === lastReport(s)!.id }" title="Последний готовый отчёт">
              <span class="t">Отчёт</span><span class="c">{{ dateTime(lastReport(s)!.createdAt) }}</span>
            </NuxtLink>
          </template>
        </template>
        <p v-if="error && !all" class="side-note">Не загрузилось</p>
        <div v-else-if="!studies" class="skeleton" style="margin: 8px; width: 70%" />
        <p v-else-if="!studies.length" class="side-note">Пока нет</p>
      </nav>
      <div class="side-foot"><ThemeToggle with-label /><span class="spacer" /><NuxtLink v-if="access && !access.demoOnly && route.path !== '/'" to="/studies/new" class="btn small" title="Создать исследование">+ Новое</NuxtLink></div>
    </aside>
    <main v-if="accessError" class="content">
      <p class="notice bad">Не удалось узнать режим доступа. {{ errorText(accessError) }}</p>
      <button class="btn block" @click="retryAccess()">Повторить</button>
    </main>
    <NuxtPage v-else-if="access" />
    <main v-else class="content"><div class="skeleton" style="width: 55%" /></main>
  </div>
</template>

<style scoped>
.side { background: var(--side); border-right: 1px solid var(--line); display: flex; flex-direction: column; overflow-y: auto; padding: 14px 10px; min-height: 0; }
.logo { display: flex; align-items: center; gap: 9px; padding: 4px 8px 14px; font-weight: 650; font-size: 14px; }
.mk { width: 20px; height: 20px; border-radius: 4px; background: var(--ink); color: var(--bg); display: grid; place-items: center; font: 600 11px var(--mono); }
.side-note { margin: 0; padding: 5px 8px; font-size: 13px; color: var(--ink-3); }
.side-foot { margin-top: auto; display: flex; align-items: center; gap: 4px; padding: 12px 0 2px; border-top: 1px solid var(--line); }
@media (max-width: 860px) { .side { display: none; } }
</style>

<style>
.nav-h { padding: 14px 8px 6px; }
.nav a, .nav button { display: flex; align-items: center; gap: 8px; width: 100%; padding: 5px 8px; border-radius: 4px; color: var(--ink-2); font-size: 13.5px; line-height: 1.35; }
.nav a:hover, .nav button:hover { background: var(--hover); color: var(--ink); }
.nav a.on { background: var(--card); color: var(--ink); box-shadow: 0 0 0 1px var(--line); font-weight: 500; }
.nav .c { margin-left: auto; font: 11.5px var(--mono); color: var(--ink-3); }
.nav .sub { padding-left: 22px; }
.nav .t { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
</style>

<script setup lang="ts">
const { data: studies, error, status, refresh } = await useAsyncData('studies', () => api<StudyListItem[]>('/studies'));
const demo = computed(() => studies.value?.find((s) => s.isDemo));
</script>

<template>
  <main class="page stack" style="--gap: 28px">
    <div class="row">
      <h1>Исследования</h1>
      <span class="spacer" />
      <NuxtLink v-if="studies?.length" to="/studies/new" class="btn primary">Новое исследование</NuxtLink>
    </div>

    <div v-if="status === 'pending' && !studies" class="stack">
      <div v-for="i in 3" :key="i" class="skeleton" :style="{ width: `${70 - i * 12}%`, height: '20px' }" />
    </div>

    <div v-else-if="error" class="notice bad stack" style="--gap: 10px">
      <p>Не удалось загрузить список: {{ errorText(error) }}</p>
      <button class="btn small" @click="refresh()">Повторить</button>
    </div>

    <div v-else-if="!studies?.length" class="empty stack" style="--gap: 18px">
      <h2>Пока ни одного исследования</h2>
      <p class="lead">
        Загрузите 3–10 расшифровок интервью (.txt, .vtt, .docx) и гипотезы. Сервис соберёт темы и проверит гипотезы, а каждую
        цитату сверит с расшифровкой: выдуманная в отчёт не попадёт. Имена и телефоны скрываются до отправки в модель.
      </p>
      <div class="row">
        <NuxtLink to="/studies/new" class="btn primary">Создать исследование</NuxtLink>
      </div>
    </div>

    <template v-else>
      <p v-if="demo" class="muted">
        Хотите сначала посмотреть на результат —
        <NuxtLink :to="demo.lastRun ? `/runs/${demo.lastRun.id}` : `/studies/${demo.id}`" class="link">откройте пример</NuxtLink>.
      </p>
      <ul class="list">
        <li v-for="s in studies" :key="s.id">
          <NuxtLink :to="`/studies/${s.id}`" class="item">
            <h3>{{ s.title }}<span v-if="s.isDemo" class="meta"> · пример</span></h3>
            <p v-if="s.goal" class="muted goal">{{ s.goal }}</p>
            <p class="meta">
              {{ s.interviewCount }} {{ plural(s.interviewCount, ['интервью', 'интервью', 'интервью']) }} ·
              <template v-if="s.lastRun">
                последний разбор {{ dateTime(s.lastRun.createdAt) }} —
                <span :class="RUN_STATUS[s.lastRun.status].cls">{{ RUN_STATUS[s.lastRun.status].text }}</span>
              </template>
              <template v-else>разбора ещё не было</template>
            </p>
          </NuxtLink>
        </li>
      </ul>
    </template>
  </main>
</template>

<style scoped>
.item { display: block; text-decoration: none; }
.item:hover h3 { color: var(--accent); }
.goal { margin: 4px 0 6px; max-width: 70ch; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; }
.empty { padding: 40px 0; }
</style>

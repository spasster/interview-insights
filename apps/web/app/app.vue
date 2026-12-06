<script setup lang="ts">
// Тема: по умолчанию как в системе, переключатель запоминает выбор.
const scheme = ref<'light dark' | 'light' | 'dark'>('light dark');
onMounted(() => {
  const saved = localStorage.getItem('scheme');
  if (saved === 'light' || saved === 'dark') scheme.value = saved;
});
watch(scheme, (v) => {
  document.documentElement.style.colorScheme = v;
  if (v === 'light dark') localStorage.removeItem('scheme');
  else localStorage.setItem('scheme', v);
});
const next = { 'light dark': 'light', light: 'dark', dark: 'light dark' } as const;
const label = { 'light dark': 'тема: как в системе', light: 'тема: светлая', dark: 'тема: тёмная' };
</script>

<template>
  <header class="top">
    <NuxtLink to="/" class="brand">Interview Insights</NuxtLink>
    <span class="meta tagline">темы из интервью с проверенными цитатами</span>
    <span class="spacer" />
    <button class="meta theme" @click="scheme = next[scheme]">{{ label[scheme] }}</button>
  </header>
  <NuxtPage />
</template>

<style scoped>
.top { display: flex; align-items: baseline; gap: 14px; padding: 16px 24px; border-bottom: 1px solid var(--line); }
.brand { font: 600 18px var(--serif); text-decoration: none; }
.theme { background: none; border: 0; cursor: pointer; white-space: nowrap; }
.brand { white-space: nowrap; }
.theme:hover { color: var(--ink); }
@media (max-width: 640px) { .tagline { display: none; } }
</style>

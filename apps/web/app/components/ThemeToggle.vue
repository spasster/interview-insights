<script setup lang="ts">
// Тема: по умолчанию как в системе, кнопка по кругу переключает системная → светлая → тёмная и запоминает выбор.
type Scheme = 'system' | 'light' | 'dark';
const scheme = useState<Scheme>('scheme', () => 'system');
onMounted(() => {
  const saved = localStorage.getItem('scheme');
  if (saved === 'light' || saved === 'dark') scheme.value = saved;
});
watch(scheme, (v) => {
  if (v === 'system') {
    delete document.documentElement.dataset.theme;
    localStorage.removeItem('scheme');
  } else {
    document.documentElement.dataset.theme = v;
    localStorage.setItem('scheme', v);
  }
});
const next = { system: 'light', light: 'dark', dark: 'system' } as const;
const label = { system: 'Тема как в системе', light: 'Светлая тема', dark: 'Тёмная тема' };
</script>

<template>
  <button class="icon" type="button" :title="`${label[scheme]} — нажмите, чтобы сменить`" :aria-label="label[scheme]" @click="scheme = next[scheme]">
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
      <template v-if="scheme === 'light'">
        <circle cx="12" cy="12" r="4" />
        <path d="M12 2.5v2M12 19.5v2M2.5 12h2M19.5 12h2M5.3 5.3l1.4 1.4M17.3 17.3l1.4 1.4M5.3 18.7l1.4-1.4M17.3 6.7l1.4-1.4" />
      </template>
      <path v-else-if="scheme === 'dark'" d="M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5Z" />
      <template v-else>
        <circle cx="12" cy="12" r="8" />
        <path d="M12 4a8 8 0 0 1 0 16z" fill="currentColor" />
      </template>
    </svg>
  </button>
</template>

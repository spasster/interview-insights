<script setup lang="ts">
// Цитаты списком: первые три, остальные — по кнопке «Показать ещё N». Порядок — по одной из каждого интервью.
const props = defineProps<{ obs: ObservationView[]; activeId?: string | null }>();
const emit = defineEmits<{ open: [o: ObservationView] }>();
const SHOWN = 3;
const open = ref(false);
const list = computed(() => spread(props.obs));
const shown = computed(() => (open.value ? list.value : list.value.slice(0, SHOWN)));
</script>

<template>
  <div>
    <QuoteItem v-for="o in shown" :key="o.id" :o="o" :active="activeId === o.id" @open="emit('open', $event)" />
    <button v-if="list.length > SHOWN" class="more" @click="open = !open">
      {{ open ? 'Свернуть' : `Показать ещё ${list.length - SHOWN}` }}
    </button>
  </div>
</template>

<style scoped>
.more { margin-top: 6px; font: 500 12.5px var(--mono); color: var(--ink-2); padding: 0; min-height: 32px; display: inline-flex; align-items: center; }
.more:hover { color: var(--ink); text-decoration: underline; text-underline-offset: 3px; }
</style>

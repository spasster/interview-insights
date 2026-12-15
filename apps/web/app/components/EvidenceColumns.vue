<script setup lang="ts">
const props = defineProps<{ h: HypothesisView; selected?: number; activeId?: string }>();
defineEmits<{ open: [o: ObservationView]; reset: [] }>();
const interviewLabels = (obs: ObservationView[]) => [...new Set(obs.map((o) => o.interview?.n))]
  .filter((n): n is number => !!n).sort((a, b) => a - b).map((n) => `И${n}`).join(', ');
const columns = computed(() => [
  { title: 'За', cls: 'b-supported', obs: props.h.support },
  { title: 'Против', cls: 'b-refuted', obs: props.h.refute },
].map((c) => ({
  ...c,
  obs: props.selected ? c.obs.filter((o) => o.interview?.n === props.selected) : c.obs,
})));
</script>

<template>
  <div v-if="selected" class="row filter">
    <strong>Интервью {{ selected }}</strong>
    <button class="link" @click="$emit('reset')">Показать все интервью</button>
  </div>
  <div class="cols">
    <div v-for="col in columns" :key="col.title">
      <div class="col-h">
        <span class="badge" :class="col.cls">{{ col.title }}</span>
        <span class="mono">{{ col.obs.length }} {{ plural(col.obs.length, ['цитата', 'цитаты', 'цитат']) }}</span>
        <span v-if="!selected && col.obs.length" class="mono">· {{ interviewLabels(col.obs) }}</span>
      </div>
      <QuoteList :key="selected" :obs="col.obs" :active-id="activeId" @open="$emit('open', $event)" />
    </div>
  </div>
</template>

<style scoped>
.filter { margin-top: 12px; font-size: 13px; }
.cols { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 20px; margin-top: 16px; }
.col-h { display: flex; align-items: center; flex-wrap: wrap; gap: 8px; padding-bottom: 6px; border-bottom: 1px solid var(--line); }
@media (max-width: 860px) { .cols { grid-template-columns: 1fr; } }
</style>

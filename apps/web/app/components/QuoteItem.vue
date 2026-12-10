<script setup lang="ts">
const props = defineProps<{ o: ObservationView; active?: boolean }>();
const emit = defineEmits<{ open: [o: ObservationView] }>();
const canOpen = computed(() => !!props.o.interview);
</script>

<template>
  <component :is="canOpen ? 'button' : 'div'" class="q" :class="{ active }" :title="o.quoteStatus === 'fuzzy' ? `${o.summary ? o.summary + ' · ' : ''}найдена с расхождениями, совпадение ≈ ${Math.round(o.score * 100)}%` : o.summary" :data-q="o.id" @click="canOpen && emit('open', o)">
    <span class="ref">
      <b>{{ o.interview ? `И${o.interview.n}` : '' }}</b>{{ timecode(o.timecode) }}
    </span>
    <span>
      <span class="qt">{{ o.quote }}</span>
    </span>
  </component>
</template>

<style scoped>
.q { display: grid; grid-template-columns: 52px minmax(0, 1fr); gap: 10px; width: calc(100% + 16px); padding: 9px 8px; margin: 0 -8px; border-radius: 4px; text-align: left; }
button.q:hover { background: var(--hover); }
div.q { cursor: default; }
.q.active { background: var(--sel-soft); box-shadow: inset 2px 0 var(--sel); }
.ref { font: 12px/1.65 var(--mono); color: var(--ink-3); }
.ref b { color: var(--ink-2); font-weight: 500; display: block; }
.qt { display: block; font-size: 14px; line-height: 1.5; }
</style>

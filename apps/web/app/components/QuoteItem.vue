<script setup lang="ts">
const props = defineProps<{ o: ObservationView; showType?: boolean; active?: boolean }>();
const emit = defineEmits<{ open: [o: ObservationView] }>();
const canOpen = computed(() => !!props.o.interview);
</script>

<template>
  <component :is="canOpen ? 'button' : 'div'" class="q" :class="{ active }" :title="o.summary" :data-q="o.id" @click="canOpen && emit('open', o)">
    <span class="ref">
      <b>{{ o.interview ? `И${o.interview.n}` : '' }}</b>{{ timecode(o.timecode) }}
    </span>
    <span>
      <span class="qt">{{ o.quote }}</span>
      <span v-if="showType || o.quoteStatus === 'fuzzy'" class="ty">
        <template v-if="showType">{{ OBS_TYPE[o.type] }}</template>
        <span v-if="o.quoteStatus === 'fuzzy'" class="st-warn" title="Нашлась в расшифровке с небольшими расхождениями">{{ showType ? ' · ' : '' }}≈ {{ Math.round(o.score * 100) }}%</span>
      </span>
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
.ty { display: block; margin-top: 3px; font: 11.5px var(--mono); color: var(--ink-3); }
</style>

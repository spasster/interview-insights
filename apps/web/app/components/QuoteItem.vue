<script setup lang="ts">
const props = defineProps<{ o: ObservationView; showType?: boolean }>();
const emit = defineEmits<{ open: [o: ObservationView] }>();
const canOpen = computed(() => !!props.o.interview);
</script>

<template>
  <figure class="quote">
    <blockquote>
      <button v-if="canOpen" class="q" :title="o.summary" @click="emit('open', o)">«{{ o.quote }}»</button>
      <span v-else class="q">«{{ o.quote }}»</span>
    </blockquote>
    <figcaption class="meta">
      <button v-if="canOpen" class="ref" @click="emit('open', o)">{{ quoteRef(o) || 'открыть' }}</button>
      <template v-if="showType"> · {{ OBS_TYPE[o.type] }}</template>
      <template v-if="o.quoteStatus === 'fuzzy'"> · <span class="st-warn" title="Нашлась в расшифровке с небольшими расхождениями">≈ {{ Math.round(o.score * 100) }}%</span></template>
    </figcaption>
  </figure>
</template>

<style scoped>
:where(.quote) { margin: 0; }
blockquote { margin: 0; padding-left: 14px; border-left: 2px solid var(--line); }
.q { all: unset; cursor: pointer; font-family: var(--serif); font-size: 1.04rem; line-height: 1.5; }
span.q { cursor: default; }
button.q:hover { color: var(--accent); }
button.q:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
figcaption { padding-left: 16px; margin-top: 4px; }
.ref { all: unset; cursor: pointer; text-decoration: underline; text-underline-offset: 3px; }
.ref:hover { color: var(--accent); }
.ref:focus-visible { outline: 2px solid var(--accent); }
</style>

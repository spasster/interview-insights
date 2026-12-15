<script setup lang="ts">
const props = defineProps<{ o: ObservationView; active?: boolean }>();
const emit = defineEmits<{ open: [o: ObservationView] }>();
const copied = ref(false);
const failed = ref(false);
let timer: ReturnType<typeof setTimeout>;
async function copy() {
  failed.value = false;
  try {
    await navigator.clipboard.writeText(quoteWithSource(props.o));
    copied.value = true;
    clearTimeout(timer);
    timer = setTimeout(() => { copied.value = false; }, 1800);
  } catch {
    failed.value = true;
  }
}
onUnmounted(() => clearTimeout(timer));
</script>

<template>
  <div class="quote" :class="{ active }">
    <button class="q" :data-q="o.id" :title="o.summary" :disabled="!o.interview" @click="emit('open', o)">
      <span class="ref">
        <b>{{ o.interview ? `И${o.interview.n}` : '' }}</b>{{ timecode(o.timecode) }}
      </span>
      <span>
        <span v-if="o.quoteStatus === 'fuzzy'" class="label st-warn">В расшифровке</span>
        <span class="qt">{{ o.quote }}</span>
        <template v-if="o.quoteStatus === 'fuzzy'">
          <span class="label">У модели</span>
          <span class="qt muted">{{ o.modelQuote }}</span>
        </template>
      </span>
    </button>
    <button v-if="o.quoteStatus === 'exact'" class="icon copy" :title="copied ? 'Скопировано' : 'Скопировать с источником'" :aria-label="copied ? 'Скопировано' : 'Скопировать с источником'" @click="copy">
      <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
        <path v-if="copied" d="m4 12 5 5L20 6" />
        <g v-else><rect x="8" y="8" width="13" height="13" rx="2" /><path d="M16 5V4a1 1 0 0 0-1-1H5a2 2 0 0 0-2 2v10a1 1 0 0 0 1 1h1" /></g>
      </svg>
    </button>
    <p v-if="failed" class="field-error" role="alert">Браузер не разрешил копирование. Выделите текст вручную.</p>
  </div>
</template>

<style scoped>
.quote { display: grid; grid-template-columns: minmax(0, 1fr) auto; align-items: start; margin: 0 -8px; border-radius: 4px; }
.q { display: grid; grid-template-columns: 48px minmax(0, 1fr); gap: 8px; padding: 9px 8px; text-align: left; }
.quote:hover { background: var(--hover); }
.quote.active { background: var(--sel-soft); box-shadow: inset 2px 0 var(--sel); }
.ref { font: 12px/1.65 var(--mono); color: var(--ink-3); }
.ref b { color: var(--ink-2); font-weight: 500; display: block; }
.qt { display: block; font-size: 14px; line-height: 1.5; overflow-wrap: anywhere; }
.label { display: block; margin: 4px 0 6px; }
.qt + .label { margin-top: 12px; }
.copy { margin-top: 4px; color: var(--ink-3); }
.field-error { grid-column: 1 / -1; margin: 0 8px 8px; }
</style>

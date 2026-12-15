<script setup lang="ts">
// Расшифровка рядом с отчётом: открывается на реплике с цитатой, цитата подсвечена. Так любой вывод проверяется за секунду.
const props = defineProps<{ o: ObservationView; interviews: { n: number; filename: string }[] }>();
const emit = defineEmits<{ close: []; 'open-iv': [n: number] }>();

const cache: Record<string, Interview> = {};
const interview = ref<Interview | null>(null);
const error = ref('');
const body = ref<HTMLElement>();

async function load() {
  const id = props.o.interview!.id;
  interview.value = null;
  error.value = '';
  try {
    const data = cache[id] ??= await api<Interview>(`/interviews/${id}`);
    if (props.o.interview?.id !== id) return;
    interview.value = data;
    await nextTick();
    const hit = body.value?.querySelector<HTMLElement>('.hit');
    if (hit && body.value) body.value.scrollTop = hit.offsetTop - body.value.clientHeight / 2 + hit.clientHeight / 2;
  } catch (e) {
    if (props.o.interview?.id === id) error.value = errorText(e);
  }
}
watch(() => props.o.id, load, { immediate: true });

function parts(t: Turn): [string, string, string] | null {
  const { turnIndex, start, end } = props.o;
  if (t.index !== turnIndex || start === null || end === null) return null;
  return [t.text.slice(0, start), t.text.slice(start, end), t.text.slice(end)];
}

const onKey = (e: KeyboardEvent) => e.key === 'Escape' && emit('close');
onMounted(() => window.addEventListener('keydown', onKey));
onUnmounted(() => window.removeEventListener('keydown', onKey));
</script>

<template>
  <aside class="pane" role="complementary" aria-label="Расшифровка интервью">
    <div class="pane-bar">
      <span class="label">Расшифровка</span>
      <span class="spacer" />
      <div class="ivtabs">
        <button v-for="iv in interviews" :key="iv.n" :class="{ on: iv.n === o.interview!.n }" :title="iv.filename" @click="emit('open-iv', iv.n)">И{{ iv.n }}</button>
      </div>
      <button class="icon" aria-label="Закрыть" @click="emit('close')">
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><path d="M6 6l12 12M18 6L6 18" /></svg>
      </button>
    </div>
    <div class="pane-info">
      <h3>И{{ o.interview!.n }} · {{ (o.interview!.title || o.interview!.filename).replace(/^Интервью \d+\.\s*/, '') }}</h3>
      <p class="mono">{{ o.interview!.filename }}<template v-if="interview"> · {{ interview.turns.length }} реплик</template></p>
      <div class="pane-q">
        <span class="label">{{ OBS_TYPE[o.type] }}<template v-if="o.timecode !== null"> · {{ timecode(o.timecode) }}</template> · {{ o.quoteStatus === 'fuzzy' ? 'найдена с расхождениями' : 'найдена дословно' }}</span>
        <template v-if="o.quoteStatus === 'fuzzy'">Модель предложила «{{ o.modelQuote }}». Сверьте с выделенным фрагментом.</template>
        <template v-else>{{ o.summary }}</template>
      </div>
      <slot />
    </div>
    <div ref="body" class="pane-body">
      <div v-if="error" class="notice bad">{{ error }} <button class="link" @click="load">Повторить</button></div>
      <div v-else-if="!interview" class="stack" style="padding: 8px">
        <div v-for="i in 6" :key="i" class="skeleton" :style="{ width: `${90 - i * 8}%` }" />
      </div>
      <template v-else>
        <div v-for="t in interview.turns" :key="t.index" class="turn" :class="{ hit: t.index === o.turnIndex, me: t.speaker === interview.interviewer }" :title="t.speaker === interview.interviewer ? 'Интервьюер' : 'Респондент'">
          <span class="who"><b>{{ t.speaker === interview.interviewer ? 'Интервьюер' : t.speaker }}</b>{{ timecode(t.start) }}</span>
          <p v-if="parts(t)">{{ parts(t)![0] }}<mark>{{ parts(t)![1] }}</mark>{{ parts(t)![2] }}</p>
          <p v-else>{{ t.text }}</p>
        </div>
      </template>
    </div>
    <div class="pane-note">Автоматическая маскировка может пропустить личные данные.</div>
  </aside>
</template>

<style scoped>
.pane { border-left: 1px solid var(--line); display: flex; flex-direction: column; min-width: 0; min-height: 0; height: 100%; background: var(--card); }
.pane-bar { height: 52px; flex: none; display: flex; align-items: center; gap: 8px; padding: 0 10px 0 16px; border-bottom: 1px solid var(--line); }
.ivtabs { display: flex; gap: 2px; overflow-x: auto; scrollbar-width: none; }
.ivtabs button { font: 500 12px var(--mono); padding: 0 8px; min-height: 32px; min-width: 32px; border-radius: 3px; color: var(--ink-3); white-space: nowrap; }
.ivtabs button:hover { background: var(--hover); color: var(--ink); }
.ivtabs button.on { background: var(--ink); color: var(--bg); }
.pane-info { max-height: 50%; overflow-y: auto; overflow-wrap: anywhere; padding: 14px 16px; border-bottom: 1px solid var(--line); flex: none; }
.pane-info h3 { font-size: 15px; font-weight: 650; overflow-wrap: anywhere; }
.pane-q { margin-top: 10px; padding: 10px 12px; border-radius: 4px; background: var(--bg); border: 1px solid var(--line); font-size: 13px; }
.pane-q .label { display: block; margin-bottom: 4px; }
.pane-body { position: relative; flex: 1; overflow-y: auto; padding: 8px 8px 80px; }
.turn { display: grid; grid-template-columns: 78px minmax(0, 1fr); gap: 8px; padding: 7px 8px; border-radius: 4px; }
.who { font: 11.5px/1.75 var(--mono); color: var(--ink-3); }
.who b { display: block; font: 500 12px/1.6 var(--sans); }
.turn p { overflow-wrap: anywhere; font-size: 13.5px; line-height: 1.55; white-space: pre-wrap; }
.turn.me p { color: var(--ink-3); }
.turn.hit { background: var(--sel-soft); }
.turn.hit .who { color: var(--sel); }
mark { background: var(--mark); color: inherit; border-radius: 2px; padding: 0 1px; }
.pane-note { padding: 8px 16px; font: 11.5px/1.5 var(--mono); color: var(--ink-3); border-top: 1px solid var(--line); flex: none; }
@media (max-width: 1240px) {
  .pane { position: fixed; top: 0; right: 0; bottom: 0; width: min(440px, 100%); z-index: 30; box-shadow: -1px 0 0 var(--line), -12px 0 32px rgb(0 0 0 / .12); }
}
@media (max-width: 860px) { .pane { width: 100%; } }
</style>

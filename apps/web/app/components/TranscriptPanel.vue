<script setup lang="ts">
// Расшифровка сбоку: открывается на реплике с цитатой, цитата подсвечена. Так любой вывод проверяется за секунду.
const props = defineProps<{ o: ObservationView }>();
const emit = defineEmits<{ close: [] }>();

const cache = useState<Record<string, Interview>>('interviews', () => ({}));
const interview = ref<Interview | null>(null);
const error = ref('');
const body = ref<HTMLElement>();

async function load() {
  const id = props.o.interview!.id;
  error.value = '';
  try {
    interview.value = cache.value[id] ??= await api<Interview>(`/interviews/${id}`);
    await nextTick();
    body.value?.querySelector('.hit')?.scrollIntoView({ block: 'center' });
  } catch (e) {
    error.value = errorText(e);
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
  <div class="backdrop" @click="emit('close')" />
  <aside class="panel" role="dialog" aria-label="Расшифровка интервью">
    <header>
      <div>
        <p class="meta">И{{ o.interview!.n }} · {{ o.interview!.filename }}</p>
        <h3>{{ o.interview!.title || 'Расшифровка' }}</h3>
      </div>
      <button class="btn small" @click="emit('close')">Закрыть</button>
    </header>
    <div ref="body" class="body">
      <div v-if="error" class="notice bad">{{ error }} <button class="link" @click="load">Повторить</button></div>
      <div v-else-if="!interview" class="stack">
        <div v-for="i in 6" :key="i" class="skeleton" :style="{ width: `${90 - i * 8}%` }" />
      </div>
      <template v-else>
        <p class="meta note">Имена, телефоны и другие персональные данные скрыты ещё при загрузке — так текст видела и модель.</p>
        <div v-for="t in interview.turns" :key="t.index" class="turn" :class="{ hit: t.index === o.turnIndex, me: t.speaker === interview.interviewer }">
          <p class="meta">{{ t.speaker === interview.interviewer ? 'Интервьюер' : 'Респондент' }}<template v-if="t.start !== null"> · {{ timecode(t.start) }}</template></p>
          <p v-if="parts(t)" class="text">{{ parts(t)![0] }}<mark>{{ parts(t)![1] }}</mark>{{ parts(t)![2] }}</p>
          <p v-else class="text">{{ t.text }}</p>
        </div>
      </template>
    </div>
  </aside>
</template>

<style scoped>
.backdrop { position: fixed; inset: 0; background: rgb(0 0 0 / 0.25); z-index: 10; }
.panel {
  position: fixed; top: 0; right: 0; bottom: 0; width: min(560px, 100%); z-index: 11;
  background: var(--bg); border-left: 1px solid var(--line); display: flex; flex-direction: column;
}
header { display: flex; gap: 12px; align-items: flex-start; justify-content: space-between; padding: 16px 20px; border-bottom: 1px solid var(--line); }
.body { overflow-y: auto; padding: 16px 20px 64px; }
.note { margin-bottom: 16px; }
.turn { padding: 8px 10px; border-radius: 6px; }
.turn + .turn { margin-top: 4px; }
.turn.me .text { color: var(--muted); }
.turn.hit { background: var(--surface); outline: 1px solid var(--line); }
.text { white-space: pre-wrap; }
mark { background: var(--mark); color: inherit; border-radius: 3px; padding: 0 2px; }
</style>

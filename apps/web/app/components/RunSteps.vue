<script setup lang="ts">
defineProps<{ steps: RunStep[] }>();

function detail(s: RunStep): string {
  if (s.status === 'failed') return s.error ?? 'ошибка';
  const m = s.meta;
  if (s.status !== 'done' || !m) return s.attempts > 1 ? `попытка ${s.attempts}` : '';
  if (s.name.startsWith('extract:')) {
    const ok = m.exact ?? 0;
    const bad = (m.not_found ?? 0) + (m.interviewer ?? 0);
    return `${ok} ${plural(ok, ['дословная цитата', 'дословные цитаты', 'дословных цитат'])}${m.fuzzy ? `, на проверку — ${m.fuzzy}` : ''}${bad ? `, ${bad} отброшено` : ''}`;
  }
  if (s.name === 'themes' && m.themes !== undefined) return `${m.themes} ${plural(m.themes, ['тема', 'темы', 'тем'])}`;
  return '';
}
</script>

<template>
  <ol class="frame steps">
    <li v-for="s in steps" :key="s.id">
      <span class="st" :class="STEP_STATUS[s.status].cls">
        <span v-if="s.status === 'running'" class="dot" />{{ STEP_STATUS[s.status].text }}
      </span>
      <span>{{ stepTitle(s.name, s.interview) }}</span>
      <span class="meta" :class="{ 'st-bad': s.status === 'failed' }">{{ detail(s) }}</span>
    </li>
  </ol>
</template>

<style scoped>
.steps { list-style: none; margin: 0; padding: 0; }
.steps li { display: grid; grid-template-columns: 96px minmax(0, 1fr); column-gap: 12px; padding: 10px 14px; border-bottom: 1px solid var(--line); }
.steps li:last-child { border-bottom: 0; }
.steps li > :last-child { grid-column: 2; }
.st { font: 12px/1.6 var(--mono); display: inline-flex; align-items: center; gap: 6px; color: var(--ink-3); }
.st.st-ok { color: var(--ok); } .st.st-bad { color: var(--bad); } .st.st-warn { color: var(--warn); } .st.st-accent { color: var(--warn); }
.dot { width: 7px; height: 7px; border-radius: 50%; background: currentColor; animation: blink 1s ease-in-out infinite; }
@keyframes blink { 50% { opacity: 0.3; } }
@media (prefers-reduced-motion: reduce) { .dot { animation: none; } }
</style>

<script setup lang="ts">
defineProps<{ steps: RunStep[] }>();

function detail(s: RunStep): string {
  if (s.status === 'failed') return s.error ?? 'ошибка';
  const m = s.meta;
  if (s.status !== 'done' || !m) return s.attempts > 1 ? `попытка ${s.attempts}` : '';
  if (s.name.startsWith('extract:')) {
    const ok = (m.exact ?? 0) + (m.fuzzy ?? 0);
    const bad = (m.not_found ?? 0) + (m.interviewer ?? 0);
    return `${ok} ${plural(ok, ['цитата проверена', 'цитаты проверены', 'цитат проверено'])}${bad ? `, ${bad} отброшено` : ''}`;
  }
  if (s.name === 'themes' && m.themes !== undefined) return `${m.themes} ${plural(m.themes, ['тема', 'темы', 'тем'])}`;
  return '';
}
</script>

<template>
  <ol class="steps">
    <li v-for="s in steps" :key="s.id">
      <span class="meta status" :class="STEP_STATUS[s.status].cls">
        <span v-if="s.status === 'running'" class="dot" />{{ STEP_STATUS[s.status].text }}
      </span>
      <span>{{ stepTitle(s.name, s.interview) }}</span>
      <span class="meta" :class="{ 'st-bad': s.status === 'failed' }">{{ detail(s) }}</span>
    </li>
  </ol>
</template>

<style scoped>
:where(.steps) { margin: 0; }
.steps { list-style: none; padding: 0; border-top: 1px solid var(--line); }
.steps li { display: grid; grid-template-columns: 84px 1fr; column-gap: 12px; padding: 10px 0; border-bottom: 1px solid var(--line); }
.steps li > :last-child { grid-column: 2; }
.status { display: inline-flex; align-items: center; gap: 6px; }
.dot { width: 7px; height: 7px; border-radius: 50%; background: currentColor; animation: blink 1s ease-in-out infinite; }
@keyframes blink { 50% { opacity: 0.3; } }
@media (prefers-reduced-motion: reduce) { .dot { animation: none; } }
</style>

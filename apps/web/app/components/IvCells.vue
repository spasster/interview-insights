<script setup lang="ts">
// Ряд ячеек «по одной на интервью»: + за, − против, ± и то и другое, · не говорили (в темах: закрашено — говорили).
defineProps<{ nums: number[]; fn: (n: number) => 'for' | 'against' | 'both' | 'none' | 'has'; titles?: Record<number, string> }>();
const GLYPH = { for: '+', against: '−', both: '±', none: '·', has: '' };
</script>

<template>
  <span class="cells">
    <span v-for="n in nums" :key="n" class="mk-c" :class="fn(n)" :title="`И${n}${titles?.[n] ? ` · ${titles[n]}` : ''}`">{{ GLYPH[fn(n)] }}</span>
  </span>
</template>

<style>
.cells { display: inline-flex; gap: 3px; }
.mk-c { display: inline-grid; place-items: center; width: 22px; height: 22px; border-radius: 3px; font: 600 13px/1 var(--mono); }
.mk-c.for { background: var(--ok-soft); color: var(--ok); }
.mk-c.against { background: var(--bad-soft); color: var(--bad); }
.mk-c.both { background: var(--warn-soft); color: var(--warn); }
.mk-c.none { color: var(--ink-3); }
.mk-c.has { background: var(--ink-2); color: var(--bg); }
.cells .mk-c { width: 20px; height: 20px; font-size: 11px; }
</style>

<script setup lang="ts">
// Верхняя полоса страницы: хлебные крошки (последняя — текущая) и кнопки справа. На телефоне сайдбара нет, тема уезжает сюда.
defineProps<{ crumbs: { text: string; to?: string }[] }>();
</script>

<template>
  <div class="bar">
    <div class="crumb">
      <template v-for="(c, i) in crumbs" :key="i">
        <span v-if="i" class="mono">/</span>
        <b v-if="i === crumbs.length - 1">{{ c.text }}</b>
        <NuxtLink v-else-if="c.to" :to="c.to" class="crumb-link">{{ c.text }}</NuxtLink>
        <span v-else>{{ c.text }}</span>
      </template>
    </div>
    <span class="spacer" />
    <slot />
    <ThemeToggle class="mob-theme" />
  </div>
</template>

<style scoped>
.bar { height: 52px; flex: none; display: flex; align-items: center; gap: 12px; padding: 0 20px; border-bottom: 1px solid var(--line); background: var(--bg); }
.crumb { display: flex; gap: 6px; align-items: center; min-width: 0; white-space: nowrap; overflow: hidden; color: var(--ink-2); }
.crumb b { color: var(--ink); font-weight: 600; overflow: hidden; text-overflow: ellipsis; flex: 0 1 auto; min-width: 0; }
.crumb-link { overflow: hidden; text-overflow: ellipsis; flex: 0 100 auto; min-width: 0; }
.crumb-link:hover { color: var(--ink); }
.mob-theme { display: none; }
@media (max-width: 860px) {
  .bar { position: sticky; top: 0; z-index: 10; padding: 0 16px; }
  .mob-theme { display: grid; }
  /* Крошка не сжимается в ноль: на узком экране это «← Назад» */
  .crumb-link { flex: none; font-size: 0; padding: 8px 0; }
  .crumb-link::before { content: '← Назад'; font-size: 14px; }
  .crumb-link + .mono { display: none; }
}
</style>

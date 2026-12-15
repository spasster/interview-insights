<script setup lang="ts">
const access = useCapabilities();
</script>

<template>
  <p v-if="access?.demoOnly" class="hint">На этом стенде можно посмотреть пример и скачать отчёт. Загрузка файлов отключена.</p>
  <p v-else-if="access?.runMode === 'unconfigured'" class="notice hint">Модель не подключена. Можно открыть пример или подготовить исследование. Для нового разбора настройте модель по инструкции в README.</p>
  <p v-else-if="access?.runMode === 'password'" class="notice hint">Для запуска разбора понадобится пароль. Просмотр примера открыт всем.</p>
</template>

<style scoped>
.notice { margin-top: 16px; color: var(--ink-2); }
</style>

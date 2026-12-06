<script setup lang="ts">
const title = ref('');
const goal = ref('');
const hypothesesText = ref('');
const saving = ref(false);
const error = ref('');
const titleError = ref('');

const hypotheses = computed(() =>
  hypothesesText.value
    .split('\n')
    .map((s) => s.replace(/^\s*(H\d+[.:)]?|\d+[.)]|[-–•])\s*/i, '').trim())
    .filter(Boolean),
);

async function submit() {
  titleError.value = title.value.trim() ? '' : 'Нужно название';
  if (titleError.value) return;
  if (hypotheses.value.length > 10) return (error.value = 'Не больше 10 гипотез');
  saving.value = true;
  error.value = '';
  try {
    const s = await api<{ id: string }>('/studies', {
      method: 'POST',
      body: { title: title.value, goal: goal.value || undefined, hypotheses: hypotheses.value },
    });
    await navigateTo(`/studies/${s.id}`);
  } catch (e) {
    error.value = errorText(e);
  } finally {
    saving.value = false;
  }
}
</script>

<template>
  <main class="page">
    <form class="stack" style="--gap: 24px; max-width: 640px" @submit.prevent="submit">
      <div class="stack" style="--gap: 6px">
        <NuxtLink to="/" class="meta">← исследования</NuxtLink>
        <h1>Новое исследование</h1>
      </div>

      <div>
        <label for="title">Название</label>
        <input id="title" v-model="title" type="text" placeholder="Например: онбординг в мобильном банке" maxlength="200" />
        <p v-if="titleError" class="field-error">{{ titleError }}</p>
      </div>

      <div>
        <label for="goal">Цель исследования <span class="muted">— необязательно</span></label>
        <textarea id="goal" v-model="goal" rows="3" maxlength="2000" placeholder="Что хотим понять: где пользователи бросают, кто принимает решение…" />
        <p class="hint">Модель учитывает цель, когда собирает темы.</p>
      </div>

      <div>
        <label for="hyp">Гипотезы <span class="muted">— по одной на строку, до 10</span></label>
        <textarea id="hyp" v-model="hypothesesText" rows="5" placeholder="Школьники бросают подготовку из-за скуки, а не из-за сложности&#10;Решение о платном курсе принимают родители" />
        <p class="hint">
          По каждой гипотезе будет вердикт и цитаты «за» и «против».
          <template v-if="hypotheses.length">Распознано: {{ hypotheses.length }}.</template>
        </p>
      </div>

      <div v-if="error" class="notice bad">{{ error }}</div>

      <div class="row">
        <button class="btn primary" type="submit" :disabled="saving">{{ saving ? 'Создаю…' : 'Создать и загрузить расшифровки' }}</button>
      </div>
    </form>
  </main>
</template>

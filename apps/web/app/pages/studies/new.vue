<script setup lang="ts">
const access = useCapabilities();
if (access.value?.demoOnly) await navigateTo('/', { replace: true });
const activeStudy = useState<string | null>('activeStudy');
activeStudy.value = null;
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
  const long = hypotheses.value.findIndex((h) => h.length > 500);
  if (long >= 0) return (error.value = `Гипотеза ${long + 1} длиннее 500 символов`);
  saving.value = true;
  error.value = '';
  try {
    const s = await api<{ id: string }>('/studies', {
      method: 'POST',
      body: { title: title.value, goal: goal.value || undefined, hypotheses: hypotheses.value },
    });
    myStudies.add(s.id);
    await navigateTo(`/studies/${s.id}`);
  } catch (e) {
    error.value = errorText(e);
  } finally {
    saving.value = false;
  }
}
</script>

<template>
  <div class="view">
    <AppBar :crumbs="[{ text: 'Исследования', to: '/' }, { text: 'Новое исследование' }]" />
    <div class="scroll">
      <main class="content narrow">
        <header class="head"><h1>Новое исследование</h1></header>
        <RunAvailability />
        <form v-if="!access?.demoOnly" class="block stack" style="--gap: 22px" @submit.prevent="submit">
          <div>
            <label for="title">Название</label>
            <input id="title" v-model="title" type="text" placeholder="Например: онбординг в мобильном банке" maxlength="200" :aria-invalid="!!titleError" :aria-describedby="titleError ? 'title-err' : undefined" :class="{ invalid: titleError }" />
            <p v-if="titleError" id="title-err" class="field-error">{{ titleError }}</p>
          </div>

          <div>
            <label for="goal">Цель исследования <span class="meta">— необязательно</span></label>
            <textarea id="goal" v-model="goal" rows="3" maxlength="2000" placeholder="Что хотим понять: где пользователи бросают, кто принимает решение…" />
            <p class="hint">Модель учитывает цель, когда собирает темы.</p>
          </div>

          <div>
            <label for="hyp">Гипотезы <span class="meta">— необязательно, по одной на строку, до 10</span></label>
            <textarea id="hyp" v-model="hypothesesText" rows="5" placeholder="Например: школьники бросают подготовку из-за скуки, а не из-за сложности&#10;Решение о платном курсе принимают родители" />
            <p class="hint">
              По каждой гипотезе будет вердикт и цитаты «за» и «против».
              <template v-if="hypotheses.length">Распознано: {{ hypotheses.length }}.</template>
            </p>
          </div>

          <p class="hint">Используйте тестовые данные. Автоматическая маскировка может пропустить личные сведения.</p>
          <div v-if="error" class="notice bad">{{ error }}</div>

          <div class="row">
            <button class="btn primary" type="submit" :disabled="saving">{{ saving ? 'Создаю…' : 'Создать и загрузить расшифровки' }}</button>
            <NuxtLink to="/" class="btn">Отмена</NuxtLink>
          </div>
        </form>
      </main>
    </div>
  </div>
</template>

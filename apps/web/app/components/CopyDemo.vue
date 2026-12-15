<script setup lang="ts">
const props = defineProps<{ studyId: string }>();
const access = useCapabilities();
const pending = ref(false);
const error = ref('');

async function copy() {
  pending.value = true;
  error.value = '';
  try {
    const study = await api<{ id: string }>(`/studies/${props.studyId}/copy-demo`, { method: 'POST' });
    myStudies.add(study.id);
    await navigateTo(`/studies/${study.id}`);
  } catch (e) {
    error.value = errorText(e);
  } finally {
    pending.value = false;
  }
}
</script>

<template>
  <div v-if="access && !access.demoOnly" class="row">
    <button class="btn small" :disabled="pending" @click="copy">{{ pending ? 'Копирую…' : 'Создать копию с этими файлами' }}</button>
    <p v-if="error" class="field-error" role="alert">{{ error }}</p>
  </div>
</template>

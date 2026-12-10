<script setup lang="ts">
// Файлы проверяются дважды: здесь — формат и размер, чтобы не гонять мусор по сети;
// на сервере — всё остальное (кодировка, похоже ли на диалог). Ошибка показывается у своего файла.
const MAX_BYTES = 5 * 1024 * 1024;
const FORMATS = ['txt', 'vtt', 'docx'];

const props = defineProps<{ studyId: string; slots: number }>();
const emit = defineEmits<{ uploaded: [] }>();

interface Row { name: string; state: 'uploading' | 'ok' | 'error'; message?: string }
const rows = ref<Row[]>([]);
const over = ref(false);
const busy = computed(() => rows.value.some((r) => r.state === 'uploading'));
const input = ref<HTMLInputElement>();

function precheck(f: File): string | null {
  const ext = f.name.split('.').pop()?.toLowerCase() ?? '';
  if (!FORMATS.includes(ext)) return `Формат .${ext || '?'} не поддерживается — нужен .txt, .vtt или .docx`;
  if (f.size === 0) return 'Файл пустой';
  if (f.size > MAX_BYTES) return `Файл ${(f.size / 1024 / 1024).toFixed(1)} МБ — максимум 5 МБ`;
  return null;
}

async function add(list: FileList | null | undefined) {
  if (!list?.length || busy.value) return;
  const files = [...list];
  const good: File[] = [];
  rows.value = files.map((f) => {
    const err = precheck(f);
    if (!err) good.push(f);
    return err ? { name: f.name, state: 'error', message: err } : { name: f.name, state: 'uploading' };
  });
  if (!good.length) return;

  const form = new FormData();
  for (const f of good) form.append('files', f, f.name);
  try {
    const res = await api<UploadResult[]>(`/studies/${props.studyId}/interviews`, { method: 'POST', body: form });
    for (const r of res) {
      const row = rows.value.find((x) => x.name === r.filename && x.state === 'uploading');
      if (row) Object.assign(row, r.ok ? { state: 'ok', message: undefined } : { state: 'error', message: r.error });
    }
    if (res.some((r) => r.ok)) emit('uploaded');
  } catch (e) {
    const msg = errorText(e);
    for (const row of rows.value) if (row.state === 'uploading') Object.assign(row, { state: 'error', message: msg });
  }
  if (input.value) input.value.value = '';
}

function drop(e: DragEvent) {
  over.value = false;
  add(e.dataTransfer?.files);
}
</script>

<template>
  <div class="stack" style="--gap: 12px">
    <label
      class="zone"
      :class="{ over, disabled: slots <= 0 }"
      role="button"
      :tabindex="slots <= 0 ? -1 : 0"
      :aria-disabled="slots <= 0"
      @keydown.enter.self.prevent="input?.click()"
      @keydown.space.self.prevent="input?.click()"
      @dragover.prevent="over = true"
      @dragleave="over = false"
      @drop.prevent="drop"
    >
      <input ref="input" type="file" multiple accept=".txt,.vtt,.docx" hidden :disabled="slots <= 0 || busy" @change="add(input?.files)" />
      <span v-if="slots <= 0">В исследовании уже 10 интервью — это максимум</span>
      <template v-else>
        <strong>{{ busy ? 'Загружаю и скрываю персональные данные…' : 'Перетащите расшифровки сюда или выберите файлы' }}</strong>
        <span class="meta">.txt, .vtt (Zoom, МТС Линк, Толк), .docx · до 5 МБ · можно ещё {{ slots }}</span>
      </template>
    </label>

    <ul v-if="rows.length" class="files">
      <li v-for="r in rows" :key="r.name">
        <span class="meta" :class="{ 'st-ok': r.state === 'ok', 'st-bad': r.state === 'error' }">
          {{ r.state === 'ok' ? 'загружен' : r.state === 'error' ? 'не загружен' : 'загружаю' }}
        </span>
        <span class="name">{{ r.name }}</span>
        <span v-if="r.message" class="msg">{{ r.message }}</span>
      </li>
    </ul>
  </div>
</template>

<style scoped>
.zone {
  display: flex; flex-direction: column; gap: 4px; align-items: center; text-align: center;
  padding: 18px; margin: 0; border: 1px dashed var(--line-2); border-radius: 6px;
  cursor: pointer; font-weight: 400; background: var(--card); color: var(--ink-2);
}
.zone strong { color: var(--ink); font-weight: 600; }
.zone:focus-visible { outline: 2px solid var(--sel); outline-offset: 2px; border-color: var(--sel); }
.zone:hover, .zone.over { border-color: var(--sel); background: var(--sel-soft); }
.zone.disabled { cursor: not-allowed; color: var(--ink-3); }
.files { list-style: none; padding: 0; margin: 0; display: grid; gap: 6px; }
.files li { display: grid; grid-template-columns: 96px 1fr; column-gap: 12px; }
.name { word-break: break-all; }
.msg { grid-column: 2; font-size: 13px; color: var(--bad); }
</style>

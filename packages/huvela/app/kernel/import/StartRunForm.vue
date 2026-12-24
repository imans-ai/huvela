<script setup lang="ts">
/**
 * Starts an Import Run in a slideover. It leads with the template of the chosen sheet (download it,
 * fill it in, upload it), then the files (CSV, one sheet per file), the mode
 * and the cutover date. The files are sent as base64 with the localised headers of every sheet, so the
 * server can map a file whose headers are in the user's language. A file over the server's limit
 * is refused here before it is uploaded.
 */
import { computed, ref, watch } from 'vue';
import { MAX_FILE_BYTES, RUN_MODES, type RunView, type StartRunState, startRunSchema, toBase64 } from './forms';
import { useHeaderLabels, useImportSheets, useStartRun, useTemplateDownload } from './queries';

const emit = defineEmits<{ started: [run: RunView] }>();
const open = defineModel<boolean>('open', { default: false });

const { t } = useI18n();
const today = () => new Date().toISOString().slice(0, 10);
const initial = (): StartRunState => ({ mode: 'initial_load', cutoverDate: today() });
const form = useImansForm(startRunSchema, initial());
const files = ref<File[] | null | undefined>([]);
const fileError = ref<string | undefined>(undefined);
let idempotencyKey = `import:${globalThis.crypto.randomUUID()}`;

watch(open, (opened) => {
  if (!opened) return;
  form.reset(initial());
  files.value = [];
  fileError.value = undefined;
  idempotencyKey = `import:${globalThis.crypto.randomUUID()}`;
});

const sheets = useImportSheets();
const labelsOf = useHeaderLabels();
const download = useTemplateDownload();
const templateSheet = ref<string | undefined>(undefined);
const templateItems = computed(() => (sheets.data ?? [])
  .filter(sheet => sheet.modes.includes(form.state.mode))
  .map(sheet => ({ value: sheet.code, label: t(sheet.labelKey) })));
watch(templateItems, (items) => {
  if (!items.some(item => item.value === templateSheet.value)) templateSheet.value = items[0]?.value;
}, { immediate: true });
const chosenTemplate = computed(() => (sheets.data ?? []).find(sheet => sheet.code === templateSheet.value));

function downloadTemplate() {
  if (chosenTemplate.value) download(chosenTemplate.value);
}
const modeItems = computed(() => RUN_MODES.map(mode => ({ value: mode, label: t(`huvela.import.modes.${mode}`) })));
const start = useStartRun();

async function onSubmit() {
  fileError.value = undefined;
  form.formError.value = null;
  const chosen = files.value ?? [];
  if (chosen.length === 0) {
    fileError.value = t('huvela.import.start.no_files');
    return;
  }
  const tooLarge = chosen.find(file => file.size > MAX_FILE_BYTES);
  if (tooLarge) {
    fileError.value = t('huvela.import.start.too_large', { file: tooLarge.name });
    return;
  }
  const encoded = await Promise.all(chosen.map(async file => ({ name: file.name, content: toBase64(new Uint8Array(await file.arrayBuffer())) })));
  const started = await start.run({
    files: encoded,
    mode: form.state.mode,
    cutoverDate: form.state.cutoverDate,
    labels: labelsOf(sheets.data ?? []),
  }, { idempotencyKey });
  if (!started) {
    form.formError.value = start.message ?? null;
    return;
  }
  form.markSaved();
  open.value = false;
  emit('started', started);
}
</script>

<template>
  <ImansFormSlideover
    v-model:open="open"
    :title="t('huvela.import.start.title')"
    :form-id="form.id"
    :submit-label="t('huvela.import.start.submit')"
    :loading="start.pending"
    :dirty="form.isDirty.value || (files?.length ?? 0) > 0"
  >
    <template #intro>
      {{ t('huvela.import.start.intro') }}
    </template>
    <section
      class="mb-6 flex flex-col gap-3 rounded-md border border-default p-4"
      :aria-label="t('huvela.import.start.template_title')"
    >
      <div class="flex items-start gap-3">
        <UIcon
          name="i-lucide-file-spreadsheet"
          class="mt-0.5 size-5 shrink-0 text-muted"
          aria-hidden="true"
        />
        <div class="flex flex-col gap-1">
          <p class="font-medium text-highlighted">
            {{ t('huvela.import.start.template_title') }}
          </p>
          <p class="text-sm text-muted">
            {{ t('huvela.import.start.template_help') }}
          </p>
        </div>
      </div>
      <UFormField
        name="template"
        :label="t('huvela.import.start.template_sheet')"
      >
        <USelect
          v-model="templateSheet"
          class="w-full"
          :items="templateItems"
          :disabled="templateItems.length === 0"
        />
      </UFormField>
      <UButton
        :label="t('huvela.import.start.template_download')"
        icon="i-lucide-download"
        color="neutral"
        variant="outline"
        class="self-start"
        :disabled="!chosenTemplate"
        @click="downloadTemplate"
      />
    </section>
    <UForm
      :id="form.id"
      :ref="form.id"
      :schema="form.schema"
      :state="form.state"
      class="flex flex-col gap-4"
      @submit="onSubmit"
    >
      <UFormField
        name="files"
        :label="t('huvela.import.start.files')"
        :description="t('huvela.import.start.files_help')"
        :error="fileError"
        required
      >
        <UFileUpload
          v-model="files"
          class="w-full"
          accept=".csv,text/csv,text/plain"
          layout="list"
          multiple
          :label="t('huvela.import.start.drop')"
          :description="t('huvela.import.start.drop_help')"
        />
      </UFormField>
      <UFormField
        name="mode"
        :label="t('huvela.import.start.mode')"
        :description="t(`huvela.import.modes.${form.state.mode}_help`)"
        required
      >
        <USelect
          v-model="form.state.mode"
          class="w-full"
          :items="modeItems"
        />
      </UFormField>
      <UFormField
        name="cutoverDate"
        :label="t('huvela.import.start.cutover')"
        :description="t('huvela.import.start.cutover_help')"
        required
      >
        <UInput
          v-model="form.state.cutoverDate"
          class="w-full"
          type="date"
        />
      </UFormField>
      <ImansFormError :message="form.formError.value" />
    </UForm>
  </ImansFormSlideover>
</template>

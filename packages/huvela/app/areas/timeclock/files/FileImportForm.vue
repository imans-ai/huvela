<script setup lang="ts">
/**
 * Sends a raw file of an external Recorder (an AFD from a plant clock) in a slideover. The server
 * reads its layout and version from the file itself, refuses one of another employer or clock, and
 * queues the import; the same file again answers the first upload. A refused file says how many
 * lines it could not read and the first of them.
 */
import { ref, watch } from 'vue';
import { z } from 'zod';
import { type ImportReceipt, useFileImport } from './queries';

const props = defineProps<{ recorderId: string; recorderName: string }>();
const emit = defineEmits<{ received: [receipt: ImportReceipt] }>();
const open = defineModel<boolean>('open', { default: false });

const { t } = useI18n();
const schema = z.object({ fileName: z.string().min(1) });
const form = useImansForm(schema, { fileName: '' });
const picked = ref<File | null>(null);
const sender = useFileImport(() => props.recorderId);

watch(open, (opened) => {
  if (!opened) return;
  form.reset({ fileName: '' });
  picked.value = null;
});

function onPick(event: Event) {
  const input = event.target as HTMLInputElement;
  const file = input.files?.[0] ?? null;
  picked.value = file;
  form.state.fileName = file?.name ?? '';
}

async function onSubmit() {
  if (!picked.value) return;
  const receipt = await sender.upload(picked.value);
  if (!receipt) {
    form.clearErrors();
    form.formError.value = sender.command.message ?? '';
    return;
  }
  form.markSaved();
  open.value = false;
  emit('received', receipt);
}
</script>

<template>
  <ImansFormSlideover
    v-model:open="open"
    :title="t('huvela.timeclock.files.upload.title', { name: props.recorderName })"
    :form-id="form.id"
    :submit-label="t('huvela.timeclock.files.upload.submit')"
    :loading="sender.command.pending"
    :dirty="form.isDirty.value"
  >
    <template #intro>
      {{ t('huvela.timeclock.files.upload.intro') }}
    </template>
    <UForm
      :id="form.id"
      :ref="form.id"
      :schema="form.schema"
      :state="form.state"
      class="flex flex-col gap-4"
      @submit="onSubmit"
    >
      <UFormField
        name="fileName"
        :label="t('huvela.timeclock.files.upload.file')"
        :description="t('huvela.timeclock.files.upload.file_help')"
        required
      >
        <input
          type="file"
          accept=".txt,.afd,text/plain"
          class="w-full text-sm"
          @change="onPick"
        >
      </UFormField>
      <ImansFormError :message="form.formError.value" />
    </UForm>
  </ImansFormSlideover>
</template>

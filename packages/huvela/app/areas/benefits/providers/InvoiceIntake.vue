<script setup lang="ts">
import { z } from 'zod';
import { useHuvelaCommand } from '../../../kernel/screens';

const emit = defineEmits<{ reconciled: [invoiceId: string] }>();
const open = defineModel<boolean>('open', { default: false });
const { t } = useI18n();
const schema = z.object({ providerId: z.uuid(), legalEntityId: z.uuid(), reference: z.string().regex(/^[a-zA-Z0-9._/-]{1,100}$/),
  from: z.string().regex(/^\d{4}-\d{2}-01$/), file: z.file().max(2 * 1024 * 1024) });
const empty = () => ({ providerId: '', legalEntityId: '', reference: '', from: '', file: undefined as File | undefined });
const state = reactive(empty());
const formId = useId();
let key = '';
const command = useHuvelaCommand<Omit<z.infer<typeof schema>, 'file'> & { file: { name: string; content: string } }, { id: string }>('POST', '/api/huvela/ui/benefits/invoices');
watch(open, (opened) => {
  if (!opened) return;
  Object.assign(state, empty());
  key = crypto.randomUUID();
});

async function submit() {
  const parsed = schema.safeParse(state);
  if (!parsed.success) return;
  const { file, ...metadata } = parsed.data;
  const bytes = new Uint8Array(await file.arrayBuffer());
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  const saved = await command.run({ ...metadata, file: { name: file.name, content: btoa(binary) } }, { idempotencyKey: key });
  if (!saved) return;
  open.value = false;
  emit('reconciled', saved.id);
}
</script>

<template>
  <ImansFormSlideover
    v-model:open="open"
    :title="t('huvela.benefits.invoice.upload')"
    :submit-label="t('huvela.benefits.invoice.reconcile')"
    :form-id="formId"
    :loading="command.pending"
  >
    <template #intro>
      {{ t('huvela.benefits.invoice.aggregate_only') }}
    </template>
    <UForm
      :id="formId"
      :schema="schema"
      :state="state"
      class="flex flex-col gap-4"
      @submit="submit"
    >
      <UFormField
        v-for="field in (['providerId', 'legalEntityId', 'reference', 'from'] as const)"
        :key="field"
        :name="field"
        :label="t(`huvela.benefits.invoice.${field}`)"
        required
      >
        <UInput
          v-model="state[field]"
          class="w-full"
          :type="field === 'from' ? 'date' : 'text'"
        />
      </UFormField>
      <UFormField
        name="file"
        :label="t('huvela.benefits.invoice.file')"
        required
      >
        <UFileUpload
          v-model="state.file"
          accept=".csv,text/csv"
        />
      </UFormField>
      <ImansFormError :message="command.message" />
    </UForm>
  </ImansFormSlideover>
</template>

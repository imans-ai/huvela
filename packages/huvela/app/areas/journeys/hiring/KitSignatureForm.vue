<script setup lang="ts">
/**
 * Records a hand-signed copy of a document of the Hiring Document Kit, scanned: whose signature it
 * is (the hire, or a school or guardian who signs on paper), the scan, the date on the paper and
 * the witnesses. For an item the Organization has no template of, the signed copy becomes the
 * document itself. Nobody accepts in the app on someone else's behalf: this records paper, and says
 * so.
 */
import { computed, ref, watch } from 'vue';
import { z } from 'zod';
import { ACCEPTED_FILES, fileProblem, toBase64 } from '../../../kernel/documents';
import { useHiringCommands } from './queries';
import type { KitDocumentView } from './types';

const props = defineProps<{ caseId: string; document: KitDocumentView | null }>();
const emit = defineEmits<{ saved: [] }>();
const open = defineModel<boolean>('open', { default: false });

const { t } = useI18n();
const commands = useHiringCommands();

interface SignatureState {
  signerId: string;
  signedOn: string;
  witnesses: string;
  note: string;
}

const pending = computed(() => (props.document?.signers ?? []).filter(signer => signer.state === 'pending'));
const initial = (): SignatureState => ({ signerId: pending.value[0]?.id ?? '', signedOn: '', witnesses: '', note: '' });
const schema = z.object({ signerId: z.string(), signedOn: z.string(), witnesses: z.string().max(1000), note: z.string().max(1000) });
const form = useImansForm(schema, initial());
const file = ref<File | null | undefined>(null);
const fileError = ref<string | undefined>(undefined);

watch(open, (opened) => {
  if (!opened) return;
  form.reset(initial());
  file.value = null;
  fileError.value = undefined;
});

const signerItems = computed(() => pending.value.map(signer => ({ value: signer.id, label: t(`huvela.journeys.hiring.kit.signers.${signer.role}`) })));

async function onSubmit(): Promise<void> {
  if (!props.document) return;
  const chosen = file.value;
  const problem = fileProblem(chosen);
  if (problem !== null || !chosen) {
    fileError.value = t(`huvela.documents.upload.${problem ?? 'no_file'}`);
    return;
  }
  const witnesses = form.state.witnesses.split('\n').map(line => line.trim()).filter(line => line !== '');
  const saved = await commands.signature.run({
    caseId: props.caseId,
    kitDocumentId: props.document.id,
    signerId: form.state.signerId === '' ? null : form.state.signerId,
    signedDocument: { file: { name: chosen.name, content: toBase64(new Uint8Array(await chosen.arrayBuffer())) }, title: null },
    signedOn: form.state.signedOn === '' ? null : form.state.signedOn,
    witnesses: witnesses.length > 0 ? witnesses : null,
    note: form.state.note.trim() === '' ? null : form.state.note.trim(),
  }, { expectedVersion: props.document.version });
  if (!saved) {
    form.formError.value = commands.signature.message ?? null;
    return;
  }
  form.markSaved();
  open.value = false;
  emit('saved');
}
</script>

<template>
  <ImansFormSlideover
    v-model:open="open"
    :title="t('huvela.journeys.hiring.kit.record_title')"
    :form-id="form.id"
    :submit-label="t('huvela.journeys.hiring.kit.record')"
    :loading="commands.signature.pending"
    :dirty="form.isDirty.value || Boolean(file)"
  >
    <template #intro>
      {{ t('huvela.journeys.hiring.kit.record_intro') }}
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
        v-if="signerItems.length > 0"
        name="signerId"
        :label="t('huvela.journeys.hiring.kit.signer')"
        required
      >
        <USelect
          v-model="form.state.signerId"
          class="w-full"
          :items="signerItems"
        />
      </UFormField>
      <UFormField
        name="file"
        :label="t('huvela.journeys.hiring.kit.scan')"
        :description="t('huvela.journeys.hiring.kit.scan_help')"
        :error="fileError"
        required
      >
        <UFileUpload
          v-model="file"
          class="w-full"
          :accept="ACCEPTED_FILES"
          layout="list"
          :label="t('huvela.journeys.hiring.kit.drop')"
        />
      </UFormField>
      <UFormField
        name="signedOn"
        :label="t('huvela.journeys.hiring.kit.signed_on')"
        :description="t('huvela.journeys.hiring.kit.signed_on_help')"
      >
        <UInput
          v-model="form.state.signedOn"
          class="w-full"
          type="date"
        />
      </UFormField>
      <UFormField
        name="witnesses"
        :label="t('huvela.journeys.hiring.kit.witnesses')"
        :description="t('huvela.journeys.hiring.kit.witnesses_help')"
      >
        <UTextarea
          v-model="form.state.witnesses"
          class="w-full"
          :rows="2"
        />
      </UFormField>
      <UFormField
        name="note"
        :label="t('huvela.journeys.hiring.kit.note')"
      >
        <UTextarea
          v-model="form.state.note"
          class="w-full"
          :rows="2"
        />
      </UFormField>
      <ImansFormError :message="form.formError.value" />
    </UForm>
  </ImansFormSlideover>
</template>

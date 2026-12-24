<script setup lang="ts">
/**
 * Records a Formality locally or waives it, in a slideover (ADR 0034): HR gives a reference or a
 * file as evidence, and the completion stays "recorded outside Huvela", distinguishable from the
 * completion of the area that owns the act. Waiving needs a reason.
 */
import { computed, reactive, watch } from 'vue';
import { useCompleteFormality, useWaiveFormality } from './queries';
import { type Formality, formalityTitleKey } from './types';

const props = defineProps<{ formality: Formality; mode: 'complete' | 'waive' }>();
const emit = defineEmits<{ saved: [] }>();
const open = defineModel<boolean>('open', { default: false });

const { t } = useI18n();
const KEY = 'huvela.time_off.formalities.form';
const complete = useCompleteFormality(() => props.formality.id);
const waive = useWaiveFormality(() => props.formality.id);
const command = computed(() => (props.mode === 'complete' ? complete : waive));

interface FormState {
  evidenceReference: string;
  note: string;
  reason: string;
  file: File | null;
}
const state = reactive<FormState>({ evidenceReference: '', note: '', reason: '', file: null });
watch(open, (opened) => {
  if (opened) Object.assign(state, { evidenceReference: '', note: '', reason: '', file: null });
});

function onFile(event: Event) {
  state.file = (event.target as HTMLInputElement).files?.[0] ?? null;
}

function readFile(file: File): Promise<{ name: string; content: string }> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(reader.error ?? new Error('read failed'));
    reader.onload = () => {
      const result = typeof reader.result === 'string' ? reader.result : '';
      resolve({ name: file.name, content: result.slice(result.indexOf(',') + 1) });
    };
    reader.readAsDataURL(file);
  });
}

async function onSubmit() {
  const saved = props.mode === 'complete'
    ? await complete.run({ evidenceReference: state.evidenceReference || null, note: state.note || null, evidence: state.file ? await readFile(state.file) : null }, { expectedVersion: props.formality.version })
    : await waive.run({ reason: state.reason }, { expectedVersion: props.formality.version });
  if (!saved) return;
  open.value = false;
  emit('saved');
}
</script>

<template>
  <ImansFormSlideover
    v-model:open="open"
    :title="t(mode === 'complete' ? `${KEY}.complete_title` : `${KEY}.waive_title`, { step: t(formalityTitleKey(formality)) })"
    form-id="formality-form"
    :submit-label="t(mode === 'complete' ? `${KEY}.complete` : `${KEY}.waive`)"
    :loading="command.pending"
  >
    <template #intro>
      {{ t(mode === 'complete' ? `${KEY}.complete_intro` : `${KEY}.waive_intro`) }}
    </template>
    <UForm
      id="formality-form"
      :state="state"
      class="flex flex-col gap-4"
      @submit="onSubmit"
    >
      <template v-if="mode === 'complete'">
        <UFormField
          name="evidenceReference"
          :label="t(`${KEY}.reference`)"
          :description="t(`${KEY}.reference_help`)"
        >
          <UInput
            v-model="state.evidenceReference"
            class="w-full"
          />
        </UFormField>
        <UFormField
          name="evidence"
          :label="t(`${KEY}.file`)"
        >
          <input
            type="file"
            accept="image/*,application/pdf"
            class="block w-full rounded-md border border-default p-3 text-default"
            :aria-label="t(`${KEY}.file`)"
            @change="onFile"
          >
        </UFormField>
        <UFormField
          name="note"
          :label="t(`${KEY}.note`)"
        >
          <UTextarea
            v-model="state.note"
            class="w-full"
            :rows="3"
          />
        </UFormField>
      </template>
      <UFormField
        v-else
        name="reason"
        :label="t(`${KEY}.reason`)"
        required
      >
        <UTextarea
          v-model="state.reason"
          class="w-full"
          :rows="3"
        />
      </UFormField>
      <ImansFormError :message="command.message" />
    </UForm>
  </ImansFormSlideover>
</template>

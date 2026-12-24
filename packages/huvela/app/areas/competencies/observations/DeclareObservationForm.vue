<script setup lang="ts">
/**
 * The person declares an Observation of their own: a competency of the library and an optional
 * note. It carries no level and never changes what was assessed; the intro says so.
 */
import { watch } from 'vue';
import { useHuvelaCommand } from '../../../kernel/screens';
import CompetencyPicker from '../CompetencyPicker.vue';
import { placeFailure } from '../model';
import { useCompetencyLibrary } from '../queries';
import { type DeclareFormState, type Observation, declareSchema } from './model';
import { BASE } from './queries';

const emit = defineEmits<{ saved: [observation: Observation] }>();
const open = defineModel<boolean>('open', { default: false });

const { t } = useI18n();
const library = useCompetencyLibrary();
const blank = (): DeclareFormState => ({ competencyId: '', note: '' });
const form = useImansForm(declareSchema, blank());
let idempotencyKey = newKey();

function newKey(): string {
  return `competency-observation:${globalThis.crypto.randomUUID()}`;
}

watch(open, (opened) => {
  if (!opened) return;
  form.reset(blank());
  idempotencyKey = newKey();
});

const declare = useHuvelaCommand<{ competencyId: string; note: string | null }, Observation>('POST', `${BASE}/observations`);

async function onSubmit() {
  const note = form.state.note.trim();
  const saved = await declare.run({ competencyId: form.state.competencyId, note: note === '' ? null : note }, { idempotencyKey });
  if (!saved) {
    const placed = placeFailure(declare.fields, Object.keys(form.state));
    form.clearErrors();
    if (placed.fields.length > 0) form.setServerErrors(Object.fromEntries(placed.fields.map(field => [field, declare.message ?? ''])));
    if (placed.strip) form.formError.value = declare.message ?? '';
    return;
  }
  form.markSaved();
  open.value = false;
  emit('saved', saved);
}
</script>

<template>
  <ImansFormSlideover
    v-model:open="open"
    :title="t('huvela.competencies.declare.title')"
    :form-id="form.id"
    :submit-label="t('huvela.competencies.declare.save')"
    :loading="declare.pending"
    :dirty="form.isDirty.value"
  >
    <template #intro>
      {{ t('huvela.competencies.declare.intro') }}
    </template>
    <UForm
      :id="form.id"
      :ref="form.id"
      :schema="form.schema"
      :state="form.state"
      class="flex flex-col gap-4"
      @submit="onSubmit"
    >
      <CompetencyPicker
        v-model="form.state.competencyId"
        name="competencyId"
        :label="t('huvela.competencies.declare.competency')"
        :competencies="library.data?.competencies ?? []"
      />
      <UFormField
        name="note"
        :label="t('huvela.competencies.declare.note')"
        :description="t('huvela.competencies.declare.note_help')"
      >
        <UTextarea
          v-model="form.state.note"
          class="w-full"
          :rows="3"
          maxlength="2000"
        />
      </UFormField>
      <ImansFormError :message="form.formError.value" />
    </UForm>
  </ImansFormSlideover>
</template>

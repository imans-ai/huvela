<script setup lang="ts">
/**
 * Registers a colleague as an assessment professional: their council registration (CRP in Brazil:
 * region and number) and the day an administrator verified it. They also need a Grant of the
 * assessment professional profile.
 */
import { watch } from 'vue';
import { z } from 'zod';
import { PersonPicker } from '../people';
import { useAssessmentAction } from './queries';

const emit = defineEmits<{ saved: [] }>();
const open = defineModel<boolean>('open', { default: false });

const { t } = useI18n();
const command = useAssessmentAction<{ personId: string; council: string; region: string; number: string; verifiedOn: string }, unknown>('POST', 'professionals');

interface ProfessionalState {
  personId: string | null;
  council: string;
  region: string;
  number: string;
  verifiedOn: string;
}

const schema = z.object({
  personId: z.string().min(1),
  council: z.string().trim().min(2).max(8),
  region: z.string().trim().min(1).max(16),
  number: z.string().trim().min(1).max(32),
  verifiedOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
});
const initial = (): ProfessionalState => ({ personId: null, council: 'CRP', region: '', number: '', verifiedOn: '' });
const form = useImansForm(schema, initial());

watch(open, (opened) => {
  if (opened) form.reset(initial());
});

async function onSubmit(): Promise<void> {
  if (!form.state.personId) return;
  const done = await command.run({ ...form.state, personId: form.state.personId });
  if (!done) {
    form.formError.value = command.message ?? null;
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
    :title="t('huvela.assessments.professionals.title')"
    :form-id="form.id"
    :submit-label="t('huvela.assessments.professionals.submit')"
    :loading="command.pending"
    :dirty="form.isDirty.value"
  >
    <template #intro>
      {{ t('huvela.assessments.professionals.intro') }}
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
        name="personId"
        :label="t('huvela.assessments.professionals.person')"
        required
      >
        <PersonPicker
          v-model="form.state.personId"
          :label="t('huvela.assessments.professionals.person')"
        />
      </UFormField>
      <UFormField
        name="council"
        :label="t('huvela.assessments.professionals.council')"
        required
      >
        <UInput
          v-model="form.state.council"
          class="w-full"
        />
      </UFormField>
      <UFormField
        name="region"
        :label="t('huvela.assessments.professionals.region')"
        required
      >
        <UInput
          v-model="form.state.region"
          class="w-full"
        />
      </UFormField>
      <UFormField
        name="number"
        :label="t('huvela.assessments.professionals.number')"
        required
      >
        <UInput
          v-model="form.state.number"
          class="w-full"
        />
      </UFormField>
      <UFormField
        name="verifiedOn"
        :label="t('huvela.assessments.professionals.verified_on')"
        required
      >
        <UInput
          v-model="form.state.verifiedOn"
          type="date"
          class="w-full"
        />
      </UFormField>
      <ImansFormError :message="form.formError.value" />
    </UForm>
  </ImansFormSlideover>
</template>

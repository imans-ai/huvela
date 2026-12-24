<script setup lang="ts">
/**
 * Sharing a result: with one named colleague or with "my manager", for 90 days by default and 365
 * at most, never beyond the result's validity. Nobody else can be chosen: there is no hiring team,
 * recruiter or Candidacy here.
 */
import { computed, watch } from 'vue';
import { z } from 'zod';
import { PersonPicker } from '../people';
import type { ShareView } from './model';
import { useAssessmentAction } from './queries';

const props = defineProps<{ resultId: string }>();
const emit = defineEmits<{ shared: [] }>();
const open = defineModel<boolean>('open', { default: false });

const { t } = useI18n();
const command = useAssessmentAction<{ recipient: { kind: 'person' | 'manager'; personId: string | null }; days: number }, ShareView>('POST', () => `results/${props.resultId}/shares`);

const KINDS = ['manager', 'person'] as const;

interface ShareState {
  kind: (typeof KINDS)[number];
  personId: string | null;
  days: number;
}

const schema = z.object({
  kind: z.enum(KINDS),
  personId: z.string().nullable(),
  days: z.number().int().min(1).max(365),
}).refine(state => state.kind === 'manager' || !!state.personId, { path: ['personId'], message: 'required' });
const form = useImansForm(schema, { kind: 'manager', personId: null, days: 90 } as ShareState);

watch(open, (opened) => {
  if (opened) form.reset({ kind: 'manager', personId: null, days: 90 });
});

const kindItems = computed(() => KINDS.map(kind => ({ value: kind, label: t(`huvela.assessments.share.to_${kind}`) })));

async function onSubmit(): Promise<void> {
  const done = await command.run({ recipient: { kind: form.state.kind, personId: form.state.kind === 'person' ? form.state.personId : null }, days: form.state.days });
  if (!done) {
    form.formError.value = command.message ?? null;
    return;
  }
  form.markSaved();
  open.value = false;
  emit('shared');
}
</script>

<template>
  <ImansFormSlideover
    v-model:open="open"
    :title="t('huvela.assessments.share.title')"
    :form-id="form.id"
    :submit-label="t('huvela.assessments.share.submit')"
    :loading="command.pending"
    :dirty="form.isDirty.value"
  >
    <template #intro>
      {{ t('huvela.assessments.share.intro') }}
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
        name="kind"
        :label="t('huvela.assessments.share.with')"
      >
        <URadioGroup
          v-model="form.state.kind"
          :items="kindItems"
        />
      </UFormField>
      <UFormField
        v-if="form.state.kind === 'person'"
        name="personId"
        :label="t('huvela.assessments.share.person')"
        required
      >
        <PersonPicker
          v-model="form.state.personId"
          :label="t('huvela.assessments.share.person')"
        />
      </UFormField>
      <UFormField
        name="days"
        :label="t('huvela.assessments.share.days')"
        :description="t('huvela.assessments.share.days_help')"
      >
        <UInputNumber
          v-model="form.state.days"
          :min="1"
          :max="365"
        />
      </UFormField>
      <ImansFormError :message="form.formError.value" />
    </UForm>
  </ImansFormSlideover>
</template>

<script setup lang="ts">
/**
 * Assesses an incident, in a slideover: whether it may cause relevant risk or damage to the people
 * affected, with the reasoning and the measures taken. With relevant risk, the authority and the
 * people affected are owed a communication; without it, the record keeps why.
 */
import { computed, watch } from 'vue';
import { useHuvelaCommand } from '../../kernel/screens';
import { type AssessState, assessSchema } from './forms';
import type { IncidentRow } from './types';

const props = defineProps<{ incident: IncidentRow }>();
const emit = defineEmits<{ saved: [incident: IncidentRow] }>();
const open = defineModel<boolean>('open', { default: false });

const { t } = useI18n();
const initial = (): AssessState => ({ relevantRisk: props.incident.relevantRisk === false ? 'no' : 'yes', assessment: props.incident.assessment ?? '' });
const form = useImansForm(assessSchema, initial());

watch(open, (opened) => {
  if (opened) form.reset(initial());
});

const riskItems = computed(() => [
  { value: 'yes', label: t('huvela.governance.incidents.assess.relevant') },
  { value: 'no', label: t('huvela.governance.incidents.assess.not_relevant') },
]);
const command = useHuvelaCommand<{ relevantRisk: boolean; assessment: string }, IncidentRow>('POST', () => `/api/huvela/ui/governance/incidents/${props.incident.id}/assess`);

async function onSubmit() {
  const saved = await command.run({ relevantRisk: form.state.relevantRisk === 'yes', assessment: form.state.assessment.trim() }, { expectedVersion: props.incident.version });
  if (!saved) {
    form.clearErrors();
    if (command.fields.includes('assessment')) form.setServerErrors({ assessment: command.message ?? '' });
    else form.formError.value = command.message ?? '';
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
    :title="t('huvela.governance.incidents.assess.title', { protocol: incident.protocol })"
    :form-id="form.id"
    :submit-label="t('huvela.governance.incidents.assess.submit')"
    :loading="command.pending"
    :dirty="form.isDirty.value"
  >
    <template #intro>
      {{ t('huvela.governance.incidents.assess.intro') }}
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
        name="relevantRisk"
        :label="t('huvela.governance.fields.relevant_risk')"
        required
      >
        <URadioGroup
          v-model="form.state.relevantRisk"
          :items="riskItems"
        />
      </UFormField>
      <UFormField
        name="assessment"
        :label="t('huvela.governance.fields.assessment')"
        :description="t('huvela.governance.fields.assessment_help')"
        required
      >
        <UTextarea
          v-model="form.state.assessment"
          class="w-full"
          :rows="6"
        />
      </UFormField>
      <ImansFormError :message="form.formError.value" />
    </UForm>
  </ImansFormSlideover>
</template>

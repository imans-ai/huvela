<script setup lang="ts">
/**
 * Notes the day a communication owed by an incident was made, to the authority or to the people
 * affected, in a slideover.
 */
import { computed, watch } from 'vue';
import { useHuvelaCommand } from '../../kernel/screens';
import { type CommunicationState, communicationSchema } from './forms';
import type { IncidentDuty, IncidentRow } from './types';

const props = defineProps<{ incident: IncidentRow; duty: IncidentDuty }>();
const emit = defineEmits<{ saved: [incident: IncidentRow] }>();
const open = defineModel<boolean>('open', { default: false });

const { t } = useI18n();
const initial = (): CommunicationState => ({ to: props.duty, on: new Date().toISOString().slice(0, 10) });
const form = useImansForm(communicationSchema, initial());

watch(open, (opened) => {
  if (opened) form.reset(initial());
});

const title = computed(() => t(`huvela.governance.incidents.communication.title_${props.duty}`));
const command = useHuvelaCommand<CommunicationState, IncidentRow>('POST', () => `/api/huvela/ui/governance/incidents/${props.incident.id}/communications`);

async function onSubmit() {
  const saved = await command.run({ to: props.duty, on: form.state.on }, { expectedVersion: props.incident.version });
  if (!saved) {
    form.clearErrors();
    if (command.fields.includes('on')) form.setServerErrors({ on: command.message ?? '' });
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
    :title="title"
    :form-id="form.id"
    :submit-label="t('huvela.governance.incidents.communication.submit')"
    :loading="command.pending"
    :dirty="form.isDirty.value"
  >
    <template #intro>
      {{ t('huvela.governance.incidents.communication.intro') }}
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
        name="on"
        :label="t('huvela.governance.fields.communicated_on')"
        required
      >
        <UInput
          v-model="form.state.on"
          class="w-full"
          type="date"
        />
      </UFormField>
      <ImansFormError :message="form.formError.value" />
    </UForm>
  </ImansFormSlideover>
</template>

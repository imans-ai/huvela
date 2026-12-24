<script setup lang="ts">
/**
 * Records the Communication of a decided case: when and how the person was told, and whether they
 * acknowledged it or refused before witnesses. Recording it applies the decided termination, opens
 * the Journey and tells whoever listens; nothing does before.
 */
import { computed, watch } from 'vue';
import { z } from 'zod';
import { useOffboardingCommands } from './queries';
import { ACKNOWLEDGEMENTS, type Acknowledgement, COMMUNICATION_MODES, type CommunicationMode, type OffboardingCaseView } from './types';

const props = defineProps<{ view: OffboardingCaseView }>();
const emit = defineEmits<{ saved: [] }>();
const open = defineModel<boolean>('open', { default: false });

const { t } = useI18n();
const commands = useOffboardingCommands();
const KEY = 'huvela.journeys.offboarding.communication';

interface CommunicationState {
  communicatedAt: string;
  mode: CommunicationMode;
  acknowledgement: Acknowledgement;
  witnesses: string;
}

const schema = z.object({
  communicatedAt: z.string().min(1),
  mode: z.enum(COMMUNICATION_MODES),
  acknowledgement: z.enum(ACKNOWLEDGEMENTS),
  witnesses: z.string().max(1000),
}).refine(value => value.acknowledgement !== 'refused_with_witnesses' || value.witnesses.trim() !== '', { path: ['witnesses'], message: 'required' });

/** Now, as the value of a `datetime-local` input. */
function nowLocal(): string {
  const now = new Date();
  return new Date(now.getTime() - now.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
}

const initial = (): CommunicationState => ({ communicatedAt: nowLocal(), mode: 'in_person', acknowledgement: 'acceptance', witnesses: '' });
const form = useImansForm(schema, initial());

watch(open, (opened) => {
  if (opened) form.reset(initial());
});

const modeItems = computed(() => COMMUNICATION_MODES.map(value => ({ value, label: t(`${KEY}.modes.${value}`) })));
const acknowledgementItems = computed(() => ACKNOWLEDGEMENTS.map(value => ({ value, label: t(`${KEY}.acknowledgements.${value}`) })));

async function onSubmit(): Promise<void> {
  const witnesses = form.state.witnesses.split('\n').map(name => name.trim()).filter(name => name !== '');
  const saved = await commands.communicate.run({
    caseId: props.view.id,
    communicatedAt: new Date(form.state.communicatedAt).toISOString(),
    mode: form.state.mode,
    acknowledgement: form.state.acknowledgement,
    witnesses,
  }, { expectedVersion: props.view.version });
  if (!saved) {
    form.formError.value = commands.communicate.message ?? null;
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
    :title="t(`${KEY}.title`)"
    :form-id="form.id"
    :submit-label="t(`${KEY}.submit`)"
    :loading="commands.communicate.pending"
    :dirty="form.isDirty.value"
  >
    <template #intro>
      {{ t(view.appliedAtCommunication ? `${KEY}.intro_applies` : `${KEY}.intro`) }}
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
        name="communicatedAt"
        :label="t(`${KEY}.communicated_at`)"
        required
      >
        <UInput
          v-model="form.state.communicatedAt"
          type="datetime-local"
          class="w-full"
        />
      </UFormField>
      <UFormField
        name="mode"
        :label="t(`${KEY}.mode`)"
        required
      >
        <USelect
          v-model="form.state.mode"
          class="w-full"
          :items="modeItems"
        />
      </UFormField>
      <UFormField
        name="acknowledgement"
        :label="t(`${KEY}.acknowledgement`)"
        required
      >
        <USelect
          v-model="form.state.acknowledgement"
          class="w-full"
          :items="acknowledgementItems"
        />
      </UFormField>
      <UFormField
        name="witnesses"
        :label="t(`${KEY}.witnesses`)"
        :description="t(`${KEY}.witnesses_help`)"
        :required="form.state.acknowledgement === 'refused_with_witnesses'"
      >
        <UTextarea
          v-model="form.state.witnesses"
          class="w-full"
          :rows="3"
        />
      </UFormField>
      <ImansFormError :message="form.formError.value" />
    </UForm>
  </ImansFormSlideover>
</template>

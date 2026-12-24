<script setup lang="ts">
/**
 * Transfers a person to another Legal Entity of the group, in a slideover: the destination, the
 * first day there (the relationship here ends the day before), an optional reason and recognised
 * service, and where the person sits at the destination (the Movement-form steps of the frame,
 * for the destination's Legal Entity). What is not changed is pre-filled from the relationship
 * here, as new values; its history stays here. HR of both companies approve once; then this
 * relationship ends and the new one starts with its own Registration Number, all or nothing.
 */
import { computed, ref, watch } from 'vue';
import { StructurePicker } from '../../../../kernel/structure';
import { movementSteps } from '../../frames';
import { kindWord } from '../core/types';
import { useEndingOptions, useTransfer } from './queries';
import { type ChainChapter, reasonLabel } from './types';

const props = defineProps<{ origin: ChainChapter | null; personId: string; today: string }>();
const emit = defineEmits<{ saved: [] }>();
const open = defineModel<boolean>('open', { default: false });

const { t, locale } = useI18n();
const KEY = 'huvela.people.relationships_chains';
const formId = 'relationships-chains-transfer';

interface TransferState {
  destinationLegalEntityId: string;
  start: string;
  reasonCode: string;
  recognisedServiceFrom: string;
}

const initial = (): TransferState => ({ destinationLegalEntityId: '', start: props.today, reasonCode: '', recognisedServiceFrom: '' });
const state = ref<TransferState>(initial());
const formError = ref<string | null>(null);
const steps = movementSteps();
const stepValues = ref<Record<string, unknown>>({});
const stepsKey = ref(0);
const factGroupOf = (stepId: string) => stepId.slice(stepId.indexOf('.') + 1);
let idempotencyKey = '';

watch(open, (opened) => {
  if (!opened) return;
  state.value = initial();
  stepValues.value = {};
  stepsKey.value += 1;
  formError.value = null;
  idempotencyKey = `people:${globalThis.crypto.randomUUID()}`;
});

const options = useEndingOptions(() => props.origin?.legalEntity.id ?? '');
const reasonItems = computed(() => (options.data?.reasons ?? []).map(item => ({ value: item.code, label: reasonLabel(item, locale.value, t) })));
const relationshipWord = computed(() => t(kindWord(props.origin?.kind ?? 'employee', 'relationship')));

/** Only the steps the person filled in: the others are pre-filled from the relationship here. */
const changedFacts = () => Object.fromEntries(steps.flatMap((step) => {
  const value = stepValues.value[step.id];
  return value && typeof value === 'object' && Object.keys(value).length > 0 ? [[factGroupOf(step.id), value]] : [];
}));

const transfer = useTransfer(() => props.origin?.relationshipId ?? '');

async function onSubmit() {
  const origin = props.origin;
  if (!origin) return;
  if (!state.value.destinationLegalEntityId) {
    formError.value = t(`${KEY}.errors.destination_required`);
    return;
  }
  const saved = await transfer.run({
    destinationLegalEntityId: state.value.destinationLegalEntityId,
    start: state.value.start,
    reasonCode: state.value.reasonCode || null,
    facts: changedFacts(),
    ...(state.value.recognisedServiceFrom ? { recognisedServiceFrom: state.value.recognisedServiceFrom } : {}),
  }, { expectedVersion: origin.version, idempotencyKey });
  if (!saved) {
    formError.value = transfer.message ?? null;
    return;
  }
  open.value = false;
  emit('saved');
}
</script>

<template>
  <ImansFormSlideover
    v-model:open="open"
    :title="t(`${KEY}.forms.transfer.title`)"
    :form-id="formId"
    :submit-label="t(`${KEY}.forms.transfer.submit`)"
    :loading="transfer.pending"
    :dirty="true"
  >
    <template #intro>
      {{ t(`${KEY}.forms.transfer.intro`, { relationship: relationshipWord }) }}
    </template>
    <form
      :id="formId"
      class="flex flex-col gap-4"
      @submit.prevent="onSubmit"
    >
      <StructurePicker
        v-model="state.destinationLegalEntityId"
        kind="legal_entity"
        name="destinationLegalEntityId"
        :label="t(`${KEY}.fields.destination`)"
        required
      />
      <UFormField
        name="start"
        :label="t(`${KEY}.fields.transfer_start`)"
        :description="t(`${KEY}.fields.transfer_start_help`)"
        required
      >
        <UInput
          v-model="state.start"
          type="date"
          class="w-full"
        />
      </UFormField>
      <UFormField
        name="reasonCode"
        :label="t(`${KEY}.fields.reason`)"
        :description="t(`${KEY}.fields.transfer_reason_help`)"
        :hint="t(`${KEY}.form.optional`)"
      >
        <USelect
          v-model="state.reasonCode"
          class="w-full"
          :items="reasonItems"
          :placeholder="t(`${KEY}.fields.reason_placeholder`)"
        />
      </UFormField>
      <UAlert
        color="info"
        variant="subtle"
        icon="i-lucide-copy"
        :title="t(`${KEY}.forms.transfer.prefill_title`)"
        :description="t(`${KEY}.forms.transfer.prefill_description`)"
      />
      <component
        :is="step.component"
        v-for="step in steps"
        :key="`${step.id}:${stepsKey}`"
        v-model="stepValues[step.id]"
        :legal-entity-id="state.destinationLegalEntityId"
        :effective-date="state.start"
        :person-id="props.personId"
      />
      <UFormField
        name="recognisedServiceFrom"
        :label="t(`${KEY}.fields.recognised_service_from`)"
        :description="t(`${KEY}.fields.transfer_recognised_help`)"
        :hint="t(`${KEY}.form.optional`)"
      >
        <UInput
          v-model="state.recognisedServiceFrom"
          type="date"
          class="w-full"
        />
      </UFormField>
      <ImansFormError :message="formError" />
    </form>
  </ImansFormSlideover>
</template>

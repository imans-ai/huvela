<script setup lang="ts">
/**
 * Records the next step of a Benefit Case in a slideover: requested (with the protocol), under
 * review, granted (from when, until when if the decision says), denied (with the outcome HR chooses
 * for the days after the employer's), appealed, ceased. The form offers only the steps the case may
 * take now; a decision re-treats the absence, which the panel shows after.
 */
import { computed, reactive, watch } from 'vue';
import { toUpload } from './file';
import { useRecordBenefitStep } from './queries';
import { type BenefitCase, type BenefitState, DENIAL_OUTCOMES, type DenialOutcome, benefitNextStates } from './types';

const props = defineProps<{ benefitCase: BenefitCase }>();
const emit = defineEmits<{ saved: [] }>();
const open = defineModel<boolean>('open', { default: false });

const { t } = useI18n();
const KEY = 'huvela.time_off.leaves.benefit';
const step = useRecordBenefitStep(() => props.benefitCase.id);

interface StepState {
  state: BenefitState;
  protocol: string;
  requestedOn: string;
  decidedOn: string;
  grantedFrom: string;
  grantedUntil: string;
  ceasedOn: string;
  denialOutcome: DenialOutcome | undefined;
  note: string;
  file: File | null;
}

const choices = computed(() => benefitNextStates(props.benefitCase.state));
const fresh = (): StepState => ({
  state: choices.value[0] ?? props.benefitCase.state,
  protocol: props.benefitCase.protocol ?? '',
  requestedOn: '',
  decidedOn: '',
  grantedFrom: props.benefitCase.dueFrom ?? '',
  grantedUntil: '',
  ceasedOn: '',
  denialOutcome: undefined,
  note: '',
  file: null,
});
const state = reactive<StepState>(fresh());
watch(open, (opened) => {
  if (opened) Object.assign(state, fresh());
});

const stateItems = computed(() => choices.value.map(value => ({ value, label: t(`huvela.time_off.leaves.benefit_states.${value}`) })));
const outcomeItems = computed(() => DENIAL_OUTCOMES.map(value => ({ value, label: t(`${KEY}.outcomes.${value}`) })));

function onFile(event: Event) {
  state.file = (event.target as HTMLInputElement).files?.[0] ?? null;
}

async function onSubmit() {
  const saved = await step.run({
    state: state.state,
    protocol: state.protocol || null,
    requestedOn: state.state === 'requested' ? state.requestedOn || null : undefined,
    decidedOn: state.state === 'granted' || state.state === 'denied' ? state.decidedOn || null : undefined,
    grantedFrom: state.state === 'granted' ? state.grantedFrom || null : undefined,
    grantedUntil: state.state === 'granted' ? state.grantedUntil || null : undefined,
    ceasedOn: state.state === 'ceased' ? state.ceasedOn || null : undefined,
    denialOutcome: state.state === 'denied' ? state.denialOutcome ?? null : undefined,
    note: state.note || null,
    evidence: state.file ? await toUpload(state.file) : null,
  }, { expectedVersion: props.benefitCase.version });
  if (!saved) return;
  open.value = false;
  emit('saved');
}
</script>

<template>
  <ImansFormSlideover
    v-model:open="open"
    :title="t(`${KEY}.form_title`)"
    form-id="benefit-step-form"
    :submit-label="t(`${KEY}.save`)"
    :loading="step.pending"
  >
    <template #intro>
      {{ t(`${KEY}.form_intro`) }}
    </template>
    <UForm
      id="benefit-step-form"
      :state="state"
      class="flex flex-col gap-4"
      @submit="onSubmit"
    >
      <UFormField
        name="state"
        :label="t(`${KEY}.step`)"
        required
      >
        <USelect
          v-model="state.state"
          :items="stateItems"
          class="w-full"
        />
      </UFormField>
      <UFormField
        name="protocol"
        :label="t(`${KEY}.protocol`)"
        :hint="t('huvela.time_off.leaves.optional')"
      >
        <UInput
          v-model="state.protocol"
          class="w-full"
        />
      </UFormField>
      <UFormField
        v-if="state.state === 'requested'"
        name="requestedOn"
        :label="t(`${KEY}.requested_on`)"
      >
        <UInput
          v-model="state.requestedOn"
          type="date"
          class="w-full"
        />
      </UFormField>
      <UFormField
        v-if="state.state === 'granted' || state.state === 'denied'"
        name="decidedOn"
        :label="t(`${KEY}.decided_on`)"
        required
      >
        <UInput
          v-model="state.decidedOn"
          type="date"
          class="w-full"
        />
      </UFormField>
      <template v-if="state.state === 'granted'">
        <UFormField
          name="grantedFrom"
          :label="t(`${KEY}.granted_from`)"
          required
        >
          <UInput
            v-model="state.grantedFrom"
            type="date"
            class="w-full"
          />
        </UFormField>
        <UFormField
          name="grantedUntil"
          :label="t(`${KEY}.granted_until`)"
          :hint="t('huvela.time_off.leaves.optional')"
        >
          <UInput
            v-model="state.grantedUntil"
            type="date"
            class="w-full"
          />
        </UFormField>
      </template>
      <UFormField
        v-if="state.state === 'denied'"
        name="denialOutcome"
        :label="t(`${KEY}.denial_outcome`)"
        :description="t(`${KEY}.denial_outcome_help`)"
      >
        <USelect
          v-model="state.denialOutcome"
          :items="outcomeItems"
          class="w-full"
        />
      </UFormField>
      <UFormField
        v-if="state.state === 'ceased'"
        name="ceasedOn"
        :label="t(`${KEY}.ceased_on`)"
        required
      >
        <UInput
          v-model="state.ceasedOn"
          type="date"
          class="w-full"
        />
      </UFormField>
      <UFormField
        name="note"
        :label="t(`${KEY}.note`)"
        :description="t('huvela.time_off.leaves.no_diagnosis')"
      >
        <UTextarea
          v-model="state.note"
          class="w-full"
          :rows="3"
        />
      </UFormField>
      <UFormField
        name="evidence"
        :label="t(`${KEY}.evidence`)"
        :hint="t('huvela.time_off.leaves.optional')"
      >
        <input
          type="file"
          accept="image/*,application/pdf"
          class="block w-full rounded-md border border-default p-3 text-default"
          :aria-label="t(`${KEY}.evidence`)"
          @change="onFile"
        >
      </UFormField>
      <ImansFormError :message="step.message" />
    </UForm>
  </ImansFormSlideover>
</template>

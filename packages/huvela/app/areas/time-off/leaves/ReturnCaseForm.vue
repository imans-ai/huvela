<script setup lang="ts">
/**
 * Opens a Return Case on an absence, or moves one: the gap after a discharge with an unfit or
 * missing fitness answer is a case, never a state with no payer. Readaptation, appeal, returned or
 * a legal decision; the fitness answer as occupational health gave it.
 */
import { computed, reactive, watch } from 'vue';
import { useOpenReturnCase, useUpdateReturnCase } from './queries';
import { FITNESS_ANSWERS, type FitnessAnswer, RETURN_CASE_REASONS, RETURN_CASE_STATES, type ReturnCase, type ReturnCaseReason, type ReturnCaseState } from './types';

const props = withDefaults(defineProps<{ absenceId: string; returnCase?: ReturnCase | null }>(), { returnCase: null });
const emit = defineEmits<{ saved: [] }>();
const open = defineModel<boolean>('open', { default: false });

const { t } = useI18n();
const KEY = 'huvela.time_off.leaves.return_case';
const opening = useOpenReturnCase(() => props.absenceId);
const updating = useUpdateReturnCase(() => props.returnCase?.id ?? '');
const editing = computed(() => props.returnCase !== null);

interface ReturnState {
  reason: ReturnCaseReason;
  state: ReturnCaseState;
  fitness: FitnessAnswer;
  decidedOn: string;
  note: string;
}

const fresh = (): ReturnState => ({
  reason: props.returnCase?.reason ?? 'benefit_ceased',
  state: props.returnCase?.state ?? 'open',
  fitness: props.returnCase?.fitness ?? 'unknown',
  decidedOn: '',
  note: props.returnCase?.note ?? '',
});
const state = reactive<ReturnState>(fresh());
watch(open, (opened) => {
  if (opened) Object.assign(state, fresh());
});

const reasonItems = computed(() => RETURN_CASE_REASONS.map(value => ({ value, label: t(`${KEY}.reasons.${value}`) })));
const stateItems = computed(() => RETURN_CASE_STATES.map(value => ({ value, label: t(`huvela.time_off.leaves.return_states.${value}`) })));
const fitnessItems = computed(() => FITNESS_ANSWERS.map(value => ({ value, label: t(`${KEY}.fitness.${value}`) })));
const command = computed(() => (editing.value ? updating : opening));

async function onSubmit() {
  const saved = editing.value
    ? await updating.run({ state: state.state, fitness: state.fitness, decidedOn: state.decidedOn || null, note: state.note || null }, { expectedVersion: props.returnCase!.version })
    : await opening.run({ reason: state.reason, fitness: state.fitness, note: state.note || null });
  if (!saved) return;
  open.value = false;
  emit('saved');
}
</script>

<template>
  <ImansFormSlideover
    v-model:open="open"
    :title="t(editing ? `${KEY}.update_title` : `${KEY}.open_title`)"
    form-id="return-case-form"
    :submit-label="t(`${KEY}.save`)"
    :loading="command.pending"
  >
    <template #intro>
      {{ t(`${KEY}.intro`) }}
    </template>
    <UForm
      id="return-case-form"
      :state="state"
      class="flex flex-col gap-4"
      @submit="onSubmit"
    >
      <UFormField
        v-if="!editing"
        name="reason"
        :label="t(`${KEY}.reason`)"
        required
      >
        <USelect
          v-model="state.reason"
          :items="reasonItems"
          class="w-full"
        />
      </UFormField>
      <UFormField
        v-else
        name="state"
        :label="t(`${KEY}.state`)"
        required
      >
        <USelect
          v-model="state.state"
          :items="stateItems"
          class="w-full"
        />
      </UFormField>
      <UFormField
        name="fitness"
        :label="t(`${KEY}.fitness_label`)"
      >
        <USelect
          v-model="state.fitness"
          :items="fitnessItems"
          class="w-full"
        />
      </UFormField>
      <UFormField
        v-if="editing && (state.state === 'returned' || state.state === 'legal_decision')"
        name="decidedOn"
        :label="t(`${KEY}.decided_on`)"
      >
        <UInput
          v-model="state.decidedOn"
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
      <ImansFormError :message="command.message" />
    </UForm>
  </ImansFormSlideover>
</template>

<script setup lang="ts">
/**
 * The assignment step of the Movement form (the hire's draft included): the Organisational Unit as
 * of the effective date, the Job, and optionally a Function (a second Job usable as one, such as a
 * shift leader). Units and Jobs restricted to another Legal Entity are not offered. While position
 * management is on, the Position comes first (`org`'s `PositionPicker`): choosing one sets the unit
 * and the Job, which then mirror it and cannot be chosen apart. Props and model as every Movement
 * step.
 */
import { reactive, ref, watch } from 'vue';
import { JobPicker, type PositionChoice, PositionPicker, UnitPicker } from '../../../org';
import type { AssignmentProposal } from './types';

const props = defineProps<{ legalEntityId: string; effectiveDate: string; personId: string }>();
const model = defineModel<AssignmentProposal | undefined>();

const { t } = useI18n();
const state = reactive<{ unitId: string | null; jobId: string; functionJobId: string; positionId: string }>({
  unitId: model.value?.unitId ?? null,
  jobId: model.value?.jobId ?? '',
  functionJobId: model.value?.functionJobId ?? '',
  positionId: model.value?.positionId ?? '',
});
/** The Position held before this Movement, offered even when it is no longer open. */
const currentPositionId = model.value?.positionId ?? null;
const positionsOn = ref(false);

function mirror(position: PositionChoice | null) {
  if (!position) return;
  state.unitId = position.unitId;
  state.jobId = position.jobId;
}

watch([state, positionsOn], () => {
  model.value = {
    unitId: state.unitId || null,
    jobId: state.jobId || null,
    functionJobId: state.functionJobId || null,
    ...(positionsOn.value ? { positionId: state.positionId || null } : {}),
  };
}, { immediate: true, deep: true });
</script>

<template>
  <fieldset class="flex flex-col gap-4">
    <legend class="mb-2 text-sm font-medium text-highlighted">
      {{ t('huvela.people.relationships_placement.groups.assignment') }}
    </legend>
    <UFormField
      v-show="positionsOn"
      name="placement.positionId"
      :label="t('huvela.people.relationships_positions.fields.position')"
      :description="t('huvela.people.relationships_positions.fields.position_help')"
      :required="positionsOn"
    >
      <PositionPicker
        v-model="state.positionId"
        :on="props.effectiveDate"
        :legal-entity-id="props.legalEntityId || null"
        :current-id="currentPositionId"
        @picked="mirror"
        @enabled="positionsOn = $event"
      />
    </UFormField>
    <UFormField
      name="placement.unitId"
      :label="t('huvela.people.relationships_placement.fields.unit')"
      required
    >
      <UnitPicker
        v-model="state.unitId"
        name="placement.unitId"
        :on="props.effectiveDate"
        :legal-entity-id="props.legalEntityId || null"
        :disabled="positionsOn"
      />
    </UFormField>
    <UFormField
      name="placement.jobId"
      :label="t('huvela.people.relationships_placement.fields.job')"
      required
    >
      <JobPicker
        v-model="state.jobId"
        :on="props.effectiveDate"
        :legal-entity-id="props.legalEntityId || null"
        :disabled="positionsOn"
      />
    </UFormField>
    <UFormField
      name="placement.functionJobId"
      :label="t('huvela.people.relationships_placement.fields.function')"
      :description="t('huvela.people.relationships_placement.fields.function_help')"
      :hint="t('huvela.people.relationships_placement.form.optional')"
    >
      <JobPicker
        v-model="state.functionJobId"
        function-only
        :on="props.effectiveDate"
        :legal-entity-id="props.legalEntityId || null"
        :none-label="t('huvela.people.relationships_placement.fields.no_function')"
      />
    </UFormField>
  </fieldset>
</template>

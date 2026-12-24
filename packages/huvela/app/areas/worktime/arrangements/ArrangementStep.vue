<script setup lang="ts">
/**
 * The Working-time Arrangement step of the Movement form (the hire's draft included): the Work
 * Schedule, the Crew for a rotating pattern, and the Control Mode with its basis when it is not
 * `punch`. Leaving everything empty takes the schedule in force, or the Organization's standard
 * schedule on a hire. Props and model as every Movement step; the value goes under the fact group
 * `worktime.arrangement`.
 */
import { computed, reactive, ref, watch } from 'vue';
import { useScheduleChoices } from './queries';
import { type ArrangementProposal, BASIS_KINDS, type BasisKind, CONTROL_MODES, type ControlMode, hoursOf } from './types';

const props = defineProps<{ legalEntityId: string; effectiveDate: string; personId: string }>();
const model = defineModel<ArrangementProposal | undefined>();

const { t } = useI18n();
const choices = useScheduleChoices(() => props.legalEntityId, null);

const state = reactive({
  scheduleId: model.value?.scheduleId ?? '',
  crewId: model.value?.crewId ?? '',
  controlMode: (model.value?.controlMode ?? 'punch') as ControlMode,
  basisKind: (model.value?.controlBasis?.kind ?? 'document') as BasisKind,
  basisRef: model.value?.controlBasis?.ref ?? '',
  basisReason: model.value?.controlBasis?.reasonCode ?? '',
});

const KEY = 'huvela.worktime.arrangements';
/** Whether the person chose a Control Mode, so `punch` is sent only when chosen (an empty step changes nothing). */
const modeTouched = ref(Boolean(model.value?.controlMode));
const modeModel = computed({
  get: () => state.controlMode,
  set: (value: ControlMode) => {
    modeTouched.value = true;
    state.controlMode = value;
  },
});
const NONE = '_none';

const scheduleItems = computed(() => [
  { value: NONE, label: t(`${KEY}.step.standard_schedule`) },
  ...(choices.data?.schedules ?? []).map((item) => {
    const name = item.builtin ? t(`${KEY}.builtin.standard`) : item.name;
    return { value: item.id, label: item.weeklySeconds === null ? name : `${name} · ${t(`${KEY}.step.per_week`, { hours: hoursOf(item.weeklySeconds) })}` };
  }),
]);
const selected = computed(() => choices.data?.schedules.find(item => item.id === state.scheduleId) ?? null);
const crewItems = computed(() => [
  { value: NONE, label: t(`${KEY}.step.no_crew`) },
  ...(choices.data?.crews ?? []).map(item => ({ value: item.id, label: item.name })),
]);
const modeItems = computed(() => CONTROL_MODES.map(value => ({ value, label: t(`${KEY}.control_modes.${value}`) })));
const basisItems = computed(() => BASIS_KINDS.map(value => ({ value, label: t(`${KEY}.basis_kinds.${value}`) })));

const scheduleModel = computed({
  get: () => state.scheduleId || NONE,
  set: (value: string) => {
    state.scheduleId = value === NONE ? '' : value;
  },
});
const crewModel = computed({
  get: () => state.crewId || NONE,
  set: (value: string) => {
    state.crewId = value === NONE ? '' : value;
  },
});

watch(state, () => {
  const basis = state.controlMode !== 'punch' && state.basisRef
    ? { kind: state.basisKind, ref: state.basisRef, reasonCode: state.basisReason || null, note: null }
    : null;
  model.value = {
    ...(state.scheduleId ? { scheduleId: state.scheduleId } : {}),
    ...(state.crewId ? { crewId: state.crewId } : {}),
    ...(state.controlMode !== 'punch' || modeTouched.value ? { controlMode: state.controlMode } : {}),
    ...(basis ? { controlBasis: basis } : {}),
  };
}, { immediate: true, deep: true });
</script>

<template>
  <fieldset class="flex flex-col gap-4">
    <legend class="mb-2 text-sm font-medium text-highlighted">
      {{ t(`${KEY}.group`) }}
    </legend>
    <UFormField
      name="arrangement.scheduleId"
      :label="t(`${KEY}.fields.schedule`)"
      :description="t(`${KEY}.step.schedule_help`)"
    >
      <USelect
        v-model="scheduleModel"
        class="w-full"
        :items="scheduleItems"
        :loading="choices.status === 'loading'"
      />
    </UFormField>
    <UFormField
      v-if="selected?.kind === 'pattern' && (choices.data?.crews.length ?? 0) > 0"
      name="arrangement.crewId"
      :label="t(`${KEY}.fields.crew`)"
      :description="t(`${KEY}.step.crew_help`)"
    >
      <USelect
        v-model="crewModel"
        class="w-full"
        :items="crewItems"
      />
    </UFormField>
    <UFormField
      name="arrangement.controlMode"
      :label="t(`${KEY}.fields.control_mode`)"
      :description="t(`${KEY}.control_modes_help.${state.controlMode}`)"
    >
      <USelect
        v-model="modeModel"
        class="w-full"
        :items="modeItems"
      />
    </UFormField>
    <template v-if="state.controlMode !== 'punch'">
      <UFormField
        name="arrangement.controlBasis.kind"
        :label="t(`${KEY}.fields.basis_kind`)"
      >
        <USelect
          v-model="state.basisKind"
          class="w-full"
          :items="basisItems"
        />
      </UFormField>
      <UFormField
        name="arrangement.controlBasis.ref"
        :label="t(`${KEY}.fields.basis_ref`)"
        :description="t(`${KEY}.step.basis_help`)"
      >
        <UInput
          v-model="state.basisRef"
          class="w-full"
        />
      </UFormField>
      <UFormField
        name="arrangement.controlBasis.reasonCode"
        :label="t(`${KEY}.fields.basis_reason`)"
        :hint="t(`${KEY}.fields.optional`)"
      >
        <UInput
          v-model="state.basisReason"
          class="w-full"
        />
      </UFormField>
    </template>
  </fieldset>
</template>

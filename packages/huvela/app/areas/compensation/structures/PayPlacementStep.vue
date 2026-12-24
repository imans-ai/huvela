<script setup lang="ts">
/**
 * The Pay Placement step of the Movement form (the fact group `pay_placement`), offered under "also
 * change" for a hire, a job change, a pay change and a transfer: the Step the person holds and,
 * rarely, an exceptional grade with its reason. Left empty, the grade comes from the Job and there
 * is no Step. The server checks the Step against the range the Movement's own values make apply;
 * the compensation panel beside the form shows the range and its Steps. Props and model as every
 * Movement step.
 */
import { computed, reactive, watch } from 'vue';
import { NONE, type PayPlacementValue } from './model';
import { useGrades } from './queries';

defineProps<{ legalEntityId: string; effectiveDate: string; personId: string }>();
const model = defineModel<PayPlacementValue | undefined>();

const { t } = useI18n();
const state = reactive<{ stepCode: string; gradeId: string; reason: string }>({
  stepCode: model.value?.stepCode ?? '',
  gradeId: model.value?.gradeOverride?.gradeId ?? NONE,
  reason: model.value?.gradeOverride?.reason ?? '',
});

const grades = useGrades();
const gradeItems = computed(() => [
  { value: NONE, label: t('huvela.compensation.structures.placement.grade_from_job') },
  ...(grades.data ?? []).filter(grade => grade.active || grade.id === state.gradeId).map(grade => ({ value: grade.id, label: `${grade.code} · ${grade.name}` })),
]);
const overriding = computed(() => state.gradeId !== NONE);

watch(state, () => {
  model.value = {
    stepCode: state.stepCode.trim() || null,
    gradeOverride: overriding.value ? { gradeId: state.gradeId, reason: state.reason.trim() } : null,
  };
}, { immediate: true, deep: true });
</script>

<template>
  <fieldset class="flex flex-col gap-4">
    <legend class="mb-2 text-sm font-medium text-highlighted">
      {{ t('huvela.compensation.structures.placement.group') }}
    </legend>
    <p class="text-sm text-muted">
      {{ t('huvela.compensation.structures.placement.intro') }}
    </p>
    <UFormField
      name="payPlacement.stepCode"
      :label="t('huvela.compensation.structures.placement.step')"
      :description="t('huvela.compensation.structures.placement.step_help')"
    >
      <UInput
        v-model="state.stepCode"
        class="w-full"
        maxlength="16"
        autocomplete="off"
      />
    </UFormField>
    <UFormField
      name="payPlacement.gradeOverride.gradeId"
      :label="t('huvela.compensation.structures.placement.grade')"
      :description="t('huvela.compensation.structures.placement.grade_help')"
    >
      <USelect
        v-model="state.gradeId"
        class="w-full"
        :items="gradeItems"
        :loading="grades.status === 'loading'"
      />
    </UFormField>
    <UFormField
      v-if="overriding"
      name="payPlacement.gradeOverride.reason"
      :label="t('huvela.compensation.structures.placement.reason')"
      required
    >
      <UTextarea
        v-model="state.reason"
        class="w-full"
        :rows="2"
        maxlength="500"
      />
    </UFormField>
  </fieldset>
</template>

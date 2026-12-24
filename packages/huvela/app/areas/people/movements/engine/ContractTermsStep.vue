<script setup lang="ts">
/**
 * The Movement form's section for the contract terms (a contract change, or the contract part of a
 * job change): contract type, planned end of a fixed term, contracted weekly hours and full-time
 * equivalent. The Worker Category and the pack's subtype stay what is in force. It starts from the
 * value it is given (what is in force, or the draft's) and sends the absolute value the Movement
 * carries. Props and model as every Movement step; the relationship core has no step of its own, so
 * the form shows this one itself rather than through the registry the hire's draft also reads.
 */
import { computed, reactive, watch } from 'vue';

interface ContractTermsValue {
  category: string | null;
  contractType: 'indefinite' | 'fixed_term';
  contractSubtype: string | null;
  plannedEnd: string | null;
  weeklyHours: string | null;
  fullTimeEquivalent: string | null;
}

interface TermsState {
  contractType: 'indefinite' | 'fixed_term';
  plannedEnd: string;
  weeklyHours: string;
  fullTimeEquivalent: string;
}

defineProps<{ legalEntityId: string; effectiveDate: string; personId: string }>();
const model = defineModel<unknown>();

const { t } = useI18n();

const text = (value: unknown): string => (typeof value === 'string' || typeof value === 'number' ? String(value) : '');
const source = (model.value && typeof model.value === 'object' ? model.value : {}) as Record<string, unknown>;
/** What the step keeps as it was: the category (`workerCategory` in force, `category` in a draft) and the pack's subtype. */
const kept = {
  category: text(source.workerCategory ?? source.category) || null,
  contractSubtype: text(source.contractSubtype) || null,
};

const state = reactive<TermsState>({
  contractType: source.contractType === 'fixed_term' ? 'fixed_term' : 'indefinite',
  plannedEnd: text(source.plannedEnd),
  weeklyHours: text(source.weeklyHours),
  fullTimeEquivalent: text(source.fullTimeEquivalent),
});

watch(state, () => {
  const value: ContractTermsValue = {
    category: kept.category,
    contractType: state.contractType,
    contractSubtype: kept.contractSubtype,
    plannedEnd: state.contractType === 'fixed_term' && state.plannedEnd ? state.plannedEnd : null,
    weeklyHours: state.weeklyHours.trim() || null,
    fullTimeEquivalent: state.fullTimeEquivalent.trim() || null,
  };
  model.value = value;
}, { deep: true, immediate: true });

const contractItems = computed<{ value: 'indefinite' | 'fixed_term'; label: string }[]>(() => [
  { value: 'indefinite', label: t('huvela.people.movements_engine.contract.indefinite') },
  { value: 'fixed_term', label: t('huvela.people.movements_engine.contract.fixed_term') },
]);
</script>

<template>
  <fieldset class="flex flex-col gap-4">
    <legend class="mb-2 text-sm font-medium text-highlighted">
      {{ t('huvela.people.movements_engine.steps.contract_terms') }}
    </legend>
    <UFormField
      name="contractTerms.contractType"
      :label="t('huvela.people.movements_engine.contract.type')"
    >
      <USelect
        v-model="state.contractType"
        class="w-full"
        :items="contractItems"
      />
    </UFormField>
    <UFormField
      v-if="state.contractType === 'fixed_term'"
      name="contractTerms.plannedEnd"
      :label="t('huvela.people.movements_engine.contract.planned_end')"
      required
    >
      <UInput
        v-model="state.plannedEnd"
        type="date"
        class="w-full"
      />
    </UFormField>
    <UFormField
      name="contractTerms.weeklyHours"
      :label="t('huvela.people.movements_engine.contract.weekly_hours')"
    >
      <UInput
        v-model="state.weeklyHours"
        inputmode="decimal"
        class="w-full"
      />
    </UFormField>
    <UFormField
      name="contractTerms.fullTimeEquivalent"
      :label="t('huvela.people.movements_engine.contract.full_time_equivalent')"
      :hint="t('huvela.people.movements_engine.contract.full_time_equivalent_hint')"
    >
      <UInput
        v-model="state.fullTimeEquivalent"
        inputmode="decimal"
        class="w-full"
      />
    </UFormField>
  </fieldset>
</template>

<script setup lang="ts">
/**
 * The Cost Allocation step of the Movement form (the hire's draft included): by default the unit's
 * own Cost Centre, which the server copies and stores; or a split across Cost Centres of the Legal
 * Entity whose shares add up to 100%, edited with `org`'s allocation editor. Props and model as
 * every Movement step.
 */
import { computed, ref, watch } from 'vue';
import { AllocationEditor, type AllocationRow } from '../../../org';
import type { CostAllocationProposal } from './types';

const props = defineProps<{ legalEntityId: string; effectiveDate: string; personId: string }>();
const model = defineModel<CostAllocationProposal | undefined>();

const { t } = useI18n();
const DEFAULT = 'default';
const SPLIT = 'split';
const choice = ref<string>(model.value?.shares?.length ? SPLIT : DEFAULT);
const rows = ref<AllocationRow[]>(model.value?.shares?.map(row => ({ ...row })) ?? []);
const choiceItems = computed(() => [
  { value: DEFAULT, label: t('huvela.people.relationships_placement.allocation.unit_default') },
  { value: SPLIT, label: t('huvela.people.relationships_placement.allocation.split') },
]);

watch([choice, rows], () => {
  model.value = choice.value === SPLIT ? { shares: rows.value.map(row => ({ costCentreId: row.costCentreId, share: row.share })) } : {};
}, { immediate: true, deep: true });
</script>

<template>
  <fieldset class="flex flex-col gap-4">
    <legend class="mb-2 text-sm font-medium text-highlighted">
      {{ t('huvela.people.relationships_placement.groups.cost_allocation') }}
    </legend>
    <UFormField
      name="placement.allocationChoice"
      :label="t('huvela.people.relationships_placement.allocation.choice')"
    >
      <URadioGroup
        v-model="choice"
        :items="choiceItems"
      />
    </UFormField>
    <UFormField
      v-if="choice === SPLIT"
      name="placement.shares"
      :label="t('huvela.people.relationships_placement.allocation.shares')"
    >
      <AllocationEditor
        v-model="rows"
        :legal-entity-id="props.legalEntityId || null"
        :on="props.effectiveDate"
      />
    </UFormField>
  </fieldset>
</template>

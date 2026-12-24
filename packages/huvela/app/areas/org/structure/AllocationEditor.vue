<script setup lang="ts">
/**
 * Edits a Cost Allocation: Cost Centres and the share each one takes, which must add up to exactly
 * 100%. Shares are decimal texts (`0.6`); the editor shows them as percentages and says how much is
 * left or over. The server checks the same rule (`checkPlacement`) when the allocation is recorded.
 *
 * @example
 * <UFormField name="costAllocation" :label="t('…')">
 *   <AllocationEditor v-model="form.state.costAllocation" :legal-entity-id="form.state.legalEntityId" />
 * </UFormField>
 */
import { computed } from 'vue';
import CostCentrePicker from './CostCentrePicker.vue';
import { type AllocationRow, allocationStatus, allocationUnits } from './model';

const props = withDefaults(defineProps<{
  legalEntityId?: string | null;
  on?: string;
}>(), {
  legalEntityId: null,
  on: '',
});

const rows = defineModel<AllocationRow[]>({ default: () => [] });

const { t, locale } = useI18n();
const percent = computed(() => new Intl.NumberFormat(locale.value, { style: 'percent', maximumFractionDigits: 2 }));
const status = computed(() => allocationStatus(rows.value));
const remaining = computed(() => {
  const total = allocationUnits(rows.value);
  return total === null ? null : (10000 - total) / 10000;
});
const statusCopy = computed(() => {
  switch (status.value) {
    case 'complete':
      return t('huvela.org.structure.allocation.complete');
    case 'under':
      return t('huvela.org.structure.allocation.under', { remaining: percent.value.format(remaining.value ?? 0) });
    case 'over':
      return t('huvela.org.structure.allocation.over', { excess: percent.value.format(-(remaining.value ?? 0)) });
    case 'duplicate':
      return t('huvela.org.structure.allocation.duplicate');
    case 'empty':
      return t('huvela.org.structure.allocation.empty');
    default:
      return t('huvela.org.structure.allocation.invalid');
  }
});

function add() {
  const left = remaining.value !== null && remaining.value > 0 ? String(remaining.value) : '';
  rows.value = [...rows.value, { costCentreId: '', share: rows.value.length === 0 ? '1' : left }];
}

function remove(index: number) {
  rows.value = rows.value.filter((_row, position) => position !== index);
}

function update(index: number, patch: Partial<AllocationRow>) {
  rows.value = rows.value.map((row, position) => (position === index ? { ...row, ...patch } : row));
}
</script>

<template>
  <div class="flex flex-col gap-3">
    <ul
      v-if="rows.length > 0"
      class="flex flex-col gap-3"
    >
      <li
        v-for="(row, index) in rows"
        :key="index"
        class="grid grid-cols-[minmax(0,1fr)_7rem_auto] items-end gap-2"
      >
        <UFormField :label="t('huvela.org.structure.allocation.centre', { position: index + 1 })">
          <CostCentrePicker
            :model-value="row.costCentreId"
            :on="props.on"
            :legal-entity-id="props.legalEntityId"
            :exclude-ids="rows.map(item => item.costCentreId)"
            @update:model-value="update(index, { costCentreId: $event })"
          />
        </UFormField>
        <UFormField :label="t('huvela.org.structure.allocation.share')">
          <UInput
            :model-value="row.share"
            inputmode="decimal"
            class="w-full"
            @update:model-value="update(index, { share: String($event) })"
          />
        </UFormField>
        <ImansIconButton
          icon="i-lucide-trash-2"
          :label="t('huvela.org.structure.allocation.remove', { position: index + 1 })"
          @click="remove(index)"
        />
      </li>
    </ul>
    <div class="flex flex-wrap items-center justify-between gap-2">
      <p
        class="text-sm"
        :class="status === 'complete' ? 'text-success' : 'text-muted'"
        role="status"
      >
        {{ statusCopy }}
      </p>
      <UButton
        :label="t('huvela.org.structure.allocation.add')"
        icon="i-lucide-plus"
        color="neutral"
        variant="outline"
        @click="add"
      />
    </div>
  </div>
</template>

<script setup lang="ts">
/**
 * Time Sheets as a table on a specialist or manager page (one block per sheet below `@3xl`): the
 * person, the dates, the computed state, the gates that do not pass and the worker's response, with
 * a selection for bulk review or closing.
 */
import { computed } from 'vue';
import { HuvelaTable, blankTableHeader } from '../../../kernel/screens';
import { type SheetSummary, failedGates, sheetColor } from './types';

const props = defineProps<{ sheets: readonly SheetSummary[]; link: (sheet: SheetSummary) => string }>();
const selected = defineModel<string[]>('selected', { default: () => [] });

const { t } = useI18n();
const format = useImansFormat();
const KEY = 'huvela.worktime.closing';
const columns = computed(() => [
  { id: 'select', header: blankTableHeader },
  { accessorKey: 'name', header: t(`${KEY}.sheets.person`) },
  { accessorKey: 'startsOn', header: t(`${KEY}.sheets.dates`) },
  { accessorKey: 'computedState', header: t(`${KEY}.sheets.state`) },
  { id: 'gates', header: t(`${KEY}.sheets.gates`) },
  { accessorKey: 'workerResponse', header: t(`${KEY}.sheets.response`) },
]);
const rows = computed(() => [...props.sheets]);

function toggle(id: string, on: boolean) {
  selected.value = on ? [...new Set([...selected.value, id])] : selected.value.filter(item => item !== id);
}

const gateText = (sheet: SheetSummary) => failedGates(sheet.gates).map(gate => t(`${KEY}.gates.${gate}`)).join(', ');
</script>

<template>
  <HuvelaTable
    :data="rows"
    :caption="t(`${KEY}.sheets.caption`)"
  >
    <template #table>
      <UTable
        :data="rows"
        :columns="columns"
        :caption="t(`${KEY}.sheets.caption`)"
      >
        <template #select-cell="{ row }">
          <UCheckbox
            :model-value="selected.includes(row.original.id)"
            :aria-label="t(`${KEY}.sheets.select`)"
            @update:model-value="(value: boolean | 'indeterminate') => toggle(row.original.id, value === true)"
          />
        </template>
        <template #name-cell="{ row }">
          <ULink
            :to="link(row.original)"
            class="font-medium"
          >
            {{ row.original.name ?? t(`${KEY}.sheets.unnamed`) }}
          </ULink>
        </template>
        <template #startsOn-cell="{ row }">
          {{ format.date(row.original.startsOn) }} – {{ format.date(row.original.endsOn) }}
        </template>
        <template #computedState-cell="{ row }">
          <UBadge
            :label="t(`${KEY}.states.${row.original.computedState}`)"
            :color="sheetColor(row.original.computedState)"
            variant="subtle"
          />
        </template>
        <template #gates-cell="{ row }">
          <span class="text-sm text-muted">{{ gateText(row.original) }}</span>
        </template>
        <template #workerResponse-cell="{ row }">
          {{ t(`${KEY}.responses.${row.original.workerResponse}`) }}
        </template>
      </UTable>
    </template>
    <template #card="{ row }">
      <div class="flex flex-col gap-2">
        <div class="flex items-center gap-3">
          <UCheckbox
            :model-value="selected.includes(row.id)"
            :aria-label="t(`${KEY}.sheets.select`)"
            @update:model-value="(value: boolean | 'indeterminate') => toggle(row.id, value === true)"
          />
          <ULink
            :to="link(row)"
            class="font-medium"
          >
            {{ row.name ?? t(`${KEY}.sheets.unnamed`) }}
          </ULink>
        </div>
        <span class="text-sm text-muted">{{ format.date(row.startsOn) }} – {{ format.date(row.endsOn) }}</span>
        <UBadge
          class="self-start"
          :label="t(`${KEY}.states.${row.computedState}`)"
          :color="sheetColor(row.computedState)"
          variant="subtle"
        />
        <span class="text-sm text-muted">{{ gateText(row) }}</span>
      </div>
    </template>
  </HuvelaTable>
</template>

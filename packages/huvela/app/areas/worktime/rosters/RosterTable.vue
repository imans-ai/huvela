<script setup lang="ts">
/**
 * The grid's table twin: one row per Planned Shift of the week shown, with the person, the date,
 * the shift, what is in force and the findings of the last check. The same facts as the grid, for
 * the keyboard, screen readers and a phone.
 */
import type { TableColumn } from '@nuxt/ui';
import { computed } from 'vue';
import { HuvelaTable } from '../../../kernel/screens';
import { useFindingText } from './copy';
import { type Draft, cellCode, cellKey, findingsByCell } from './grid';
import type { RosterFinding, RosterMemberRow, RosterTemplate } from './types';

const props = defineProps<{
  rows: RosterMemberRow[];
  days: string[];
  draft: Draft;
  templates: RosterTemplate[];
  findings: RosterFinding[];
}>();

const { t, locale } = useI18n();
const KEY = 'huvela.worktime.rosters';

interface Line {
  key: string;
  name: string;
  date: string;
  shift: string;
  inForce: string;
  findings: string;
}

const dayFormat = computed(() => new Intl.DateTimeFormat(locale.value, { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' }));
const findingText = useFindingText();
const words = computed(() => ({ rest: t(`${KEY}.kinds.rest`), standby: t(`${KEY}.kinds.standby`), work: t(`${KEY}.kinds.work`) }));

const lines = computed<Line[]>(() => {
  const byCell = findingsByCell(props.findings);
  return props.rows.flatMap(row => props.days.filter(date => row.memberDates.includes(date)).map((date) => {
    const shift = props.draft.get(cellKey(row.relationshipId, date));
    const inForce = row.published.find(cell => cell.date === date) ?? null;
    return {
      key: cellKey(row.relationshipId, date),
      name: row.name ?? t(`${KEY}.grid.unnamed`),
      date: dayFormat.value.format(new Date(`${date}T00:00:00Z`)),
      shift: cellCode(shift, props.templates, words.value) ?? '—',
      inForce: cellCode(inForce, props.templates, words.value) ?? '—',
      findings: (byCell.get(cellKey(row.relationshipId, date)) ?? []).map(findingText).join(' · '),
    };
  }));
});

const columns = computed<TableColumn<Line>[]>(() => [
  { accessorKey: 'name', header: t(`${KEY}.grid.person`) },
  { accessorKey: 'date', header: t(`${KEY}.table.date`) },
  { accessorKey: 'shift', header: t(`${KEY}.table.draft`) },
  { accessorKey: 'inForce', header: t(`${KEY}.table.in_force`) },
  { accessorKey: 'findings', header: t(`${KEY}.table.findings`) },
]);
</script>

<template>
  <HuvelaTable
    :data="lines"
    :caption="t(`${KEY}.table.caption`)"
  >
    <template #table>
      <UTable
        :data="lines"
        :columns="columns"
        :caption="t(`${KEY}.table.caption`)"
      />
    </template>
    <template #card="{ row }">
      <div class="flex flex-col gap-1 py-3">
        <span class="font-medium text-highlighted">{{ row.name }}</span>
        <span class="text-sm text-default">{{ row.date }} · {{ row.shift }}</span>
        <span class="text-sm text-muted">{{ t(`${KEY}.table.in_force`) }}: {{ row.inForce }}</span>
        <span
          v-if="row.findings"
          class="text-sm text-warning"
        >{{ row.findings }}</span>
      </div>
    </template>
  </HuvelaTable>
</template>

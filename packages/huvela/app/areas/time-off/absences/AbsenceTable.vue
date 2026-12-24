<script setup lang="ts">
/**
 * A list of absences as a table from `@3xl` and one block per absence below (`HuvelaTable`): who
 * (unless the list is one Person's), what the viewer may see of the type (the type, else the
 * category, else only "away"), the dates, the state and a link to the absence. Shared by the
 * specialist list and the Person Record tab.
 */
import { computed } from 'vue';
import { HuvelaTable } from '../../../kernel/screens';
import { useTimeFormat } from '../../../kernel/time';
import { typeName } from '../types';
import { type AbsenceRow, STATE_COLORS, categoryOf, typeOf } from './types';

const props = withDefaults(defineProps<{ rows: readonly AbsenceRow[]; caption: string; showPerson?: boolean }>(), { showPerson: true });

const { t, locale } = useI18n();
const format = useTimeFormat();

const what = (row: AbsenceRow) => {
  const type = typeOf(row);
  if (type) return typeName(type, locale.value, t);
  const category = categoryOf(row);
  if (category) return t(`huvela.time_off.categories.${category}`);
  return t('huvela.time_off.absences.list.away');
};

const dates = (row: AbsenceRow) => {
  if (row.dayPart !== 'full') {
    const part = row.dayPart === 'interval' && row.startTime && row.endTime
      ? t('huvela.time_off.absences.list.interval', { from: row.startTime.slice(0, 5), to: row.endTime.slice(0, 5) })
      : t(`huvela.time_off.absences.day_parts.${row.dayPart}`);
    return `${format.date(row.startsOn)} · ${part}`;
  }
  if (row.endsOn) return t('huvela.time_off.absences.list.between', { from: format.date(row.startsOn), to: format.date(row.endsOn) });
  if (row.expectedEnd) return t('huvela.time_off.absences.list.expected_until', { from: format.date(row.startsOn), to: format.date(row.expectedEnd) });
  return t('huvela.time_off.absences.list.since', { from: format.date(row.startsOn) });
};

const columns = computed(() => [
  ...(props.showPerson ? [{ accessorKey: 'personName', header: t('huvela.time_off.absences.fields.person') }] : []),
  { id: 'what', header: t('huvela.time_off.absences.fields.type') },
  { id: 'dates', header: t('huvela.time_off.absences.fields.dates') },
  { id: 'state', header: t('huvela.time_off.absences.fields.state') },
  { id: 'actions', header: '' },
]);
</script>

<template>
  <HuvelaTable
    :data="rows"
    :caption="caption"
  >
    <template #table>
      <UTable
        :data="[...rows]"
        :columns="columns"
        :caption="caption"
      >
        <template #personName-cell="{ row }">
          <span class="font-medium text-highlighted">{{ row.original.personName ?? t('huvela.time_off.absences.list.unnamed') }}</span>
        </template>
        <template #what-cell="{ row }">
          {{ what(row.original) }}
        </template>
        <template #dates-cell="{ row }">
          <span class="tabular-nums">{{ dates(row.original) }}</span>
        </template>
        <template #state-cell="{ row }">
          <div class="flex flex-wrap items-center gap-2">
            <UBadge
              :label="t(`huvela.time_off.absences.states.${row.original.state}`)"
              :color="STATE_COLORS[row.original.state]"
              variant="subtle"
            />
            <UBadge
              v-if="row.original.inProgress"
              :label="t('huvela.time_off.absences.list.in_progress')"
              color="info"
              variant="subtle"
            />
          </div>
        </template>
        <template #actions-cell="{ row }">
          <div class="flex justify-end">
            <UButton
              :label="t('huvela.time_off.absences.list.details')"
              :to="`/huvela/time-off/absences/${row.original.id}`"
              color="neutral"
              variant="outline"
            />
          </div>
        </template>
      </UTable>
    </template>
    <template #card="{ row }">
      <div class="flex flex-col gap-2">
        <span
          v-if="showPerson"
          class="font-medium text-highlighted"
        >{{ row.personName ?? t('huvela.time_off.absences.list.unnamed') }}</span>
        <span :class="showPerson ? 'text-sm' : 'font-medium text-highlighted'">{{ what(row) }}</span>
        <span class="text-sm tabular-nums">{{ dates(row) }}</span>
        <div class="flex flex-wrap items-center gap-2">
          <UBadge
            :label="t(`huvela.time_off.absences.states.${row.state}`)"
            :color="STATE_COLORS[row.state]"
            variant="subtle"
          />
          <UBadge
            v-if="row.inProgress"
            :label="t('huvela.time_off.absences.list.in_progress')"
            color="info"
            variant="subtle"
          />
        </div>
        <div class="flex flex-wrap gap-2">
          <UButton
            :label="t('huvela.time_off.absences.list.details')"
            :to="`/huvela/time-off/absences/${row.id}`"
            color="neutral"
            variant="outline"
          />
        </div>
      </div>
    </template>
  </HuvelaTable>
</template>

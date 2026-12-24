<script setup lang="ts">
/**
 * Absences as large rows: the type (or "Away" when the reader may see dates only), the dates or the
 * part of the day, and "awaiting confirmation" for a notice HR has not confirmed yet.
 */
import { typeName } from '../types';
import type { AbsenceItem } from './types';
import { useTimeFormat } from '../../../kernel/time';

defineProps<{ absences: readonly AbsenceItem[] }>();

const { t, locale } = useI18n();
const format = useTimeFormat();

function when(item: AbsenceItem): string {
  if (item.coverage === 'partial' && item.startTime && item.endTime) {
    return t('huvela.time_off_requests.list.interval', { date: format.date(item.from), from: item.startTime.slice(0, 5), to: item.endTime.slice(0, 5) });
  }
  if (item.coverage === 'partial') return t(`huvela.time_off_requests.day_parts_on.${item.dayPart}`, { date: format.date(item.from) });
  if (item.from === item.to) return format.date(item.from);
  return t('huvela.time_off_requests.list.dates', { from: format.date(item.from), to: format.date(item.to) });
}
</script>

<template>
  <ul
    role="list"
    class="grid grid-cols-1 gap-3"
  >
    <li
      v-for="item in absences"
      :key="`${item.absenceId}-${item.from}`"
      class="flex min-h-16 flex-col gap-2 rounded-md border border-default bg-default p-4 @3xl:flex-row @3xl:items-center"
    >
      <span class="min-w-0 flex-1">
        <span class="block font-heading text-base font-medium text-highlighted">
          {{ item.type ? typeName(item.type, locale, key => t(key)) : t('huvela.time_off_requests.list.away') }}
        </span>
        <span class="mt-1 block text-sm text-muted">{{ when(item) }}</span>
      </span>
      <UBadge
        v-if="item.state === 'reported'"
        :label="t('huvela.time_off_requests.list.awaiting_confirmation')"
        color="warning"
        variant="subtle"
        class="self-start @3xl:self-center"
      />
    </li>
  </ul>
</template>

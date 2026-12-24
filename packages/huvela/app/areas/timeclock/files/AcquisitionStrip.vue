<script setup lang="ts">
/**
 * The Acquisition of one Recorder, day by day: each day's state as an icon and a label (never
 * colour alone), with its marks and those waiting in the Attribution Inbox. A list, so it reads the
 * same on a phone and to a screen reader.
 */
import { useTimeFormat } from '../../../kernel/time';
import type { AcquisitionDay, AcquisitionState } from './queries';

const props = defineProps<{
  days: readonly AcquisitionDay[];
  /** The accessible name of the list. */
  label: string;
}>();

const { t } = useI18n();
const format = useTimeFormat();

const LOOK: Readonly<Record<AcquisitionState, { readonly icon: string; readonly color: 'success' | 'warning' | 'error' | 'neutral' }>> = {
  complete: { icon: 'i-lucide-circle-check', color: 'success' },
  waiting: { icon: 'i-lucide-user-search', color: 'warning' },
  gap: { icon: 'i-lucide-circle-x', color: 'error' },
  not_due: { icon: 'i-lucide-clock', color: 'neutral' },
  direct: { icon: 'i-lucide-radio', color: 'neutral' },
};
</script>

<template>
  <ul
    class="grid grid-cols-2 gap-2 @3xl:grid-cols-7"
    :aria-label="props.label"
  >
    <li
      v-for="day in props.days"
      :key="day.date"
      class="flex flex-col gap-1 rounded-md border border-default p-2"
    >
      <span class="text-sm text-muted">{{ format.date(day.date) }}</span>
      <UBadge
        :label="t(`huvela.timeclock.files.acquisition.states.${day.state}`)"
        :icon="LOOK[day.state].icon"
        :color="LOOK[day.state].color"
        variant="subtle"
        class="self-start"
      />
      <span class="text-sm text-muted">{{ t('huvela.timeclock.files.acquisition.marks', day.marks) }}</span>
      <span
        v-if="day.unattributed > 0"
        class="text-sm text-muted"
      >{{ t('huvela.timeclock.files.acquisition.unattributed', day.unattributed) }}</span>
    </li>
  </ul>
</template>

<script setup lang="ts">
/**
 * A legal deadline as a countdown: a badge with the days left ("Due soon" from three days before),
 * "Due today" on the day, or "Overdue" with the days late, and the date beside it. The words and
 * the icon carry the state; the colour only repeats it. `today` is the UTC date the server decides
 * standings on (`deadlineToday`).
 */
import { computed } from 'vue';
import { useTimeFormat } from '../../kernel/time';
import { type DeadlineState, daysUntil, deadlineState } from './deadlines';

const props = defineProps<{ dueOn: string; today: string }>();
const { t } = useI18n();
const format = useTimeFormat();

const ICONS: Readonly<Record<DeadlineState, string>> = {
  on_time: 'i-lucide-calendar-clock',
  due_soon: 'i-lucide-alarm-clock',
  overdue: 'i-lucide-alarm-clock-off',
};
const COLORS: Readonly<Record<DeadlineState, 'neutral' | 'warning' | 'error'>> = {
  on_time: 'neutral',
  due_soon: 'warning',
  overdue: 'error',
};

const state = computed(() => deadlineState(props.dueOn, props.today));
const left = computed(() => daysUntil(props.dueOn, props.today));
const label = computed(() => {
  if (state.value === 'overdue') return t('huvela.governance.countdown.overdue', { count: -left.value }, -left.value);
  if (left.value === 0) return t('huvela.governance.countdown.today');
  if (state.value === 'due_soon') return t('huvela.governance.countdown.due_soon', { count: left.value }, left.value);
  return t('huvela.governance.countdown.left', { count: left.value }, left.value);
});
</script>

<template>
  <span class="inline-flex flex-wrap items-center gap-2">
    <UBadge
      :label="label"
      :icon="ICONS[state]"
      :color="COLORS[state]"
      variant="subtle"
    />
    <time
      :datetime="dueOn"
      class="text-sm text-muted tabular-nums"
    >{{ t('huvela.governance.countdown.on', { date: format.date(dueOn) }) }}</time>
  </span>
</template>

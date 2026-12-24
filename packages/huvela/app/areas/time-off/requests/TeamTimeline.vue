<script setup lang="ts">
/**
 * Who of a manager's team is away: one lane per report over the range, absences solid (the type
 * only when the reader may see it), requests waiting for a decision striped and opening the
 * request, and above the lanes how many reports are away each day. No threshold and no percentage:
 * "maximum away at once" is deferred, so the page shows who is away, never whether it is enough.
 * Below `@3xl` the lanes become the timeline's own list by day; from `@3xl` the same facts are also
 * listed by day beneath the lanes (the twin).
 */
import { computed, ref } from 'vue';
import { LaneTimeline, fitScale, useLaneTimelineCopy } from '../../../kernel/visual';
import { typeName } from '../types';
import { awayPerDay, groupByDay, teamLanes } from './forms';
import type { TeamTimeOffView } from './types';
import { useTimeFormat } from '../../../kernel/time';

const props = defineProps<{ view: TeamTimeOffView }>();

const { t, locale } = useI18n();
const format = useTimeFormat();
const copy = useLaneTimelineCopy(() => t('huvela.time_off_requests.team.timeline_title'));
const focused = ref<string>();

const nextDay = (date: string) => {
  const [year, month, day] = date.split('-').map(Number);
  return new Date(Date.UTC(year ?? 1970, (month ?? 1) - 1, (day ?? 1) + 1)).toISOString().slice(0, 10);
};

const picture = computed(() => {
  const range = { from: props.view.from, to: nextDay(props.view.to) };
  const lanes = teamLanes(props.view, {
    away: item => (item.type ? typeName(item.type, locale.value, key => t(key)) : t('huvela.time_off_requests.list.away')),
    pending: t('huvela.time_off_requests.team.pending_segment'),
    partOfDay: t('huvela.time_off_requests.list.part_of_day'),
    awaitingConfirmation: t('huvela.time_off_requests.list.awaiting_confirmation'),
  });
  return { range, lanes, scale: fitScale(range) };
});
const counts = computed(() => awayPerDay(props.view.away, props.view.from, props.view.to).filter(day => day.count > 0));
const days = computed(() => groupByDay(props.view.away, props.view.from, props.view.to));
</script>

<template>
  <div class="flex flex-col gap-4">
    <ul
      v-if="counts.length > 0"
      role="list"
      class="flex flex-wrap gap-2"
      :aria-label="t('huvela.time_off_requests.team.count_strip')"
    >
      <li
        v-for="day in counts"
        :key="day.date"
      >
        <UBadge
          color="neutral"
          variant="subtle"
          :label="t('huvela.time_off_requests.team.away_on_day', { date: format.date(day.date), count: day.count }, day.count)"
        />
      </li>
    </ul>
    <LaneTimeline
      v-model:focused="focused"
      :lanes="picture.lanes"
      :scale="picture.scale"
      :range="picture.range"
      :copy="copy"
    />
    <ol
      role="list"
      class="hidden flex-col gap-4 @3xl:flex"
      :aria-label="t('huvela.time_off_requests.team.by_day')"
    >
      <li
        v-for="day in days"
        :key="day.date"
        class="flex flex-col gap-2"
      >
        <h3 class="font-heading text-sm font-semibold text-highlighted">
          {{ format.date(day.date) }}
        </h3>
        <ul
          role="list"
          class="flex flex-col gap-2"
        >
          <li
            v-for="item in day.items"
            :key="`${item.absenceId}-${day.date}`"
            class="flex min-h-12 items-center justify-between gap-3 rounded-md border border-default bg-default px-4 py-2"
          >
            <span class="min-w-0">
              <span class="block font-medium text-highlighted">{{ item.name }}</span>
              <span class="block text-sm text-muted">
                {{ item.type ? typeName(item.type, locale, key => t(key)) : t('huvela.time_off_requests.list.away') }}<template v-if="item.coverage === 'partial'"> · {{ t('huvela.time_off_requests.list.part_of_day') }}</template>
              </span>
            </span>
            <UBadge
              v-if="item.state === 'reported'"
              :label="t('huvela.time_off_requests.list.awaiting_confirmation')"
              color="warning"
              variant="subtle"
            />
          </li>
        </ul>
      </li>
    </ol>
  </div>
</template>

<script setup lang="ts">
/**
 * HR's Home card "Active relationships": active Employment Relationships at each month end over the
 * last twelve months (the current month counted today), drawn with `ChartFrame`, whose table twin
 * carries the same numbers. The latest count and the change over the year are printed above the
 * chart. The server shows the card only when there is something to count.
 */
import { computed } from 'vue';
import { ChartFrame } from '../../../../kernel/visual';
import { headcountOf, monthLabel } from './types';

const props = withDefaults(defineProps<{ data?: unknown }>(), { data: undefined });

const { t, locale } = useI18n();
const KEY = 'huvela.people.relationships_core.headcount';

const points = computed(() => headcountOf(props.data));
const latest = computed(() => points.value.at(-1) ?? null);
const change = computed(() => {
  const first = points.value[0];
  const last = latest.value;
  return first && last ? last.active - first.active : 0;
});
const rows = computed(() => points.value.map(point => ({ month: point.month, active: point.active })));
const label = (value: unknown) => {
  const month = String(value);
  const text = monthLabel(month, locale.value);
  return month === latest.value?.month ? t(`${KEY}.so_far`, { month: text }) : text;
};
const changeText = computed(() => {
  if (change.value === 0) return t(`${KEY}.change_none`);
  const amount = new Intl.NumberFormat(locale.value, { signDisplay: 'always' }).format(change.value);
  return t(`${KEY}.change`, { amount });
});
</script>

<template>
  <UCard>
    <ImansSectionHeader
      :title="t(`${KEY}.title`)"
      :description="t(`${KEY}.description`)"
    />
    <div class="flex flex-col gap-4">
      <p
        v-if="latest"
        class="flex flex-wrap items-baseline gap-x-3 gap-y-1"
      >
        <span class="text-2xl font-semibold tabular-nums text-highlighted">{{ new Intl.NumberFormat(locale).format(latest.active) }}</span>
        <span class="text-sm text-muted">{{ t(`${KEY}.latest`) }}</span>
        <span class="text-sm text-default">{{ changeText }}</span>
      </p>
      <ChartFrame
        type="line"
        :data="rows"
        index="month"
        :categories="[{ key: 'active', label: t(`${KEY}.series`) }]"
        :label="t(`${KEY}.title`)"
        :info="{ measures: t(`${KEY}.info.measures`), period: t(`${KEY}.info.period`), excludes: t(`${KEY}.info.excludes`) }"
        :table="{ caption: t(`${KEY}.table_caption`), index: t(`${KEY}.month`) }"
        :state="rows.length > 0 ? 'ready' : 'empty'"
        :format-index="label"
        :height="200"
        :points="true"
      />
    </div>
  </UCard>
</template>

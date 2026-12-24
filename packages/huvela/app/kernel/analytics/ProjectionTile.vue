<script setup lang="ts">
import { computed } from 'vue';
import { ChartFrame } from '../visual';
import { formatValue } from './cells';
import type { Projection } from './types';

const props = defineProps<{ projection: Projection; title: string }>();
const { t, locale } = useI18n();
const copy = 'huvela.insights.boards.projections';
const categories = computed(() => props.projection.series.map(({ labelKey }, index) => ({ key: `series${index}`, label: t(labelKey) })));
const data = computed(() => (props.projection.series[0]?.cells ?? []).map(({ from }, index) => ({
  month: from,
  ...Object.fromEntries(props.projection.series.map((series, position) => [`series${position}`, series.cells[index]?.value ?? null])),
})));
const visible = computed(() => props.projection.series.some(({ cells }) => cells.some(({ value }) => value !== null)));
const explanation = computed(() => t(`${copy}.explain_${props.projection.method}`));
const format = (value: number) => props.projection.currency
  ? new Intl.NumberFormat(locale.value, { style: 'currency', currency: props.projection.currency }).format(value)
  : formatValue(value, props.projection.unit, locale.value);
const formatMonth = (month: unknown) => new Intl.DateTimeFormat(locale.value, { month: 'short', year: 'numeric', timeZone: 'UTC' }).format(new Date(`${String(month)}T00:00:00Z`));
</script>

<template>
  <section
    class="flex flex-col gap-3 rounded-md border border-default p-4"
    :aria-label="title"
    :data-method="projection.method"
  >
    <header class="flex items-start justify-between gap-2">
      <h3 class="font-medium text-highlighted">
        {{ title }} · {{ t(`${copy}.${projection.method}`) }}
      </h3>
      <UBadge
        color="neutral"
        variant="subtle"
        :label="t(`${copy}.label`)"
      />
    </header>
    <p class="text-sm text-muted">
      {{ explanation }}
    </p>
    <ChartFrame
      :data="data"
      index="month"
      :categories="categories"
      :projection="categories.map(({ key }) => key)"
      :label="title"
      :info="{ measures: explanation, period: t(`${copy}.horizon`), excludes: t(`${copy}.excludes`) }"
      :table="{ caption: title, index: t('huvela.analytics.tile.bucket') }"
      :format="format"
      :format-index="formatMonth"
      :state="visible ? 'ready' : 'empty'"
      :empty="{ title: t(`${copy}.unavailable`) }"
      :height="160"
    />
  </section>
</template>

<style scoped>
/* Each layer is neutral; the plan/assumption and estimates have distinct dash lengths. */
:deep(.huvela-chart-frame[data-dashed~="2"] path[stroke="var(--ts-chart-2)"]) {
  stroke-dasharray: 10 4;
}

[data-method="run_rate"] :deep(.huvela-chart-frame[data-dashed~="1"] path[stroke="var(--ts-chart-1)"]),
[data-method="same_period_last_year"] :deep(.huvela-chart-frame[data-dashed~="1"] path[stroke="var(--ts-chart-1)"]) {
  stroke-dasharray: 2 4;
}
</style>

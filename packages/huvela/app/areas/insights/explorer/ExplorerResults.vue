<script setup lang="ts">
import { computed, reactive, ref, shallowRef } from 'vue';
import { ExplanationDrawer, type Explanation, type MetricCell, type ScopeOption, formatValue, reasonKey } from '../../../kernel/analytics';
import { HuvelaTable } from '../../../kernel/screens';
import { ChartFrame } from '../../../kernel/visual';
import { type Exploration, copy } from './queries';

const props = defineProps<{ result: Exploration; labels?: Readonly<Record<string, readonly ScopeOption[]>> }>();
const { t, te, locale } = useI18n();
const open = ref(false);
const selected = shallowRef<{ cell: MetricCell; explanation: Explanation }>();
const chartSeries = reactive<Record<string, string | undefined>>({});
const panels = computed(() => props.result.series.flatMap(({ metric, current, comparison }) => [
  { key: `${metric}:current`, label: t(`${copy}.current`), data: current },
  ...(comparison ? [{ key: `${metric}:comparison`, label: t(`${copy}.comparison`), data: comparison }] : []),
]));
const columns = computed(() => [
  { id: 'bucket', header: t(`${copy}.bucket`) },
  { id: 'coordinates', header: t(`${copy}.dimensions`) },
  { id: 'value', header: t(`${copy}.value`) },
]);
function labelValue(dimension: string, value: string | null) {
  if (value === null) return t(`${copy}.unknown`);
  return props.labels?.[dimension]?.find(({ id }) => id === value)?.label ?? value;
}
function coordinates(cell: MetricCell, explanation: Explanation) {
  return Object.entries(cell.coordinates).map(([dimension, value]) => {
    const key = explanation.dimensions.find(({ code }) => code === dimension)?.labelKey;
    return `${key && te(key) ? t(key) : dimension}: ${labelValue(dimension, value)}`;
  }).join(' · ') || t(`${copy}.total`);
}
const coordinateKey = (cell: MetricCell) => JSON.stringify(Object.entries(cell.coordinates));
function selections(cells: readonly MetricCell[], explanation: Explanation) {
  return [...new Map(cells.map(cell => [coordinateKey(cell), coordinates(cell, explanation)])).entries()]
    .map(([value, label]) => ({ value, label }));
}
function chartCells(cells: readonly MetricCell[], key: string) {
  const found = chartSeries[key];
  const wanted = found && cells.some(cell => coordinateKey(cell) === found) ? found : coordinateKey(cells[0] ?? { coordinates: {} } as MetricCell);
  return cells.filter(cell => coordinateKey(cell) === wanted);
}
const hidden = (cell: MetricCell) => {
  const key = reasonKey(cell);
  return key ? t(key) : '';
};
const cellText = (cell: MetricCell, explanation: Explanation) => cell.value === null
  ? `— ${hidden(cell)}`
  : `${formatValue(cell.value, explanation.formula.unit, locale.value)}${cell.provisional ? ` · ${t(`${copy}.provisional`)}` : ''}`;
function explain(cell: MetricCell, explanation: Explanation) {
  selected.value = { cell, explanation };
  open.value = true;
}
</script>

<template>
  <div class="grid min-w-0 gap-4 @3xl:grid-cols-2">
    <UCard
      v-for="panel in panels"
      :key="panel.key"
      class="min-w-0"
    >
      <template #header>
        <ImansSectionHeader
          :title="t(panel.data.explanation.metric.labelKey)"
          :description="panel.label"
        />
      </template>
      <div
        v-if="result.display !== 'table'"
        class="hidden @3xl:block"
      >
        <UFormField
          v-if="selections(panel.data.cells, panel.data.explanation).length > 1"
          :label="t(`${copy}.dimensions`)"
        >
          <USelect
            :model-value="chartSeries[panel.key] ?? selections(panel.data.cells, panel.data.explanation)[0]?.value"
            :items="selections(panel.data.cells, panel.data.explanation)"
            @update:model-value="chartSeries[panel.key] = $event"
          />
        </UFormField>
        <ChartFrame
          :type="result.display"
          :data="chartCells(panel.data.cells, panel.key).map(cell => ({ point: cell.bucket, value: cell.value }))"
          index="point"
          :categories="[{ key: 'value', label: t(`${copy}.value`) }]"
          :label="t(panel.data.explanation.metric.labelKey)"
          :info="{ measures: t(panel.data.explanation.metric.formulaKey), period: `${panel.data.explanation.period.from} – ${panel.data.explanation.period.to}`, excludes: t(panel.data.explanation.metric.exclusionsKey ?? 'huvela.analytics.tile.excludes_nothing') }"
          :table="{ caption: t(panel.data.explanation.metric.labelKey), index: t(`${copy}.bucket`) }"
          :suppressed="chartCells(panel.data.cells, panel.key).filter(cell => cell.reason !== null).map(cell => ({ index: cell.bucket, reason: hidden(cell) }))"
          :state="panel.data.cells.length ? 'ready' : 'empty'"
        />
      </div>
      <HuvelaTable
        :data="[...panel.data.cells]"
        :caption="t(panel.data.explanation.metric.labelKey)"
      >
        <template #table>
          <UTable
            :data="[...panel.data.cells]"
            :columns="columns"
            :caption="t(panel.data.explanation.metric.labelKey)"
          >
            <template #bucket-cell="{ row }">
              {{ row.original.bucket === 'total' ? t(`${copy}.total`) : row.original.bucket }}
            </template>
            <template #coordinates-cell="{ row }">
              {{ coordinates(row.original, panel.data.explanation) }}
            </template>
            <template #value-cell="{ row }">
              <UButton
                variant="link"
                color="neutral"
                @click="explain(row.original, panel.data.explanation)"
              >
                {{ cellText(row.original, panel.data.explanation) }}
              </UButton>
            </template>
          </UTable>
        </template>
        <template #card="{ row }">
          <p>{{ row.bucket === 'total' ? t(`${copy}.total`) : row.bucket }} · {{ coordinates(row, panel.data.explanation) }}</p>
          <UButton
            variant="link"
            color="neutral"
            @click="explain(row, panel.data.explanation)"
          >
            {{ cellText(row, panel.data.explanation) }}
          </UButton>
        </template>
      </HuvelaTable>
    </UCard>
    <ExplanationDrawer
      v-model:open="open"
      :cell="selected?.cell ?? null"
      :explanation="selected?.explanation ?? null"
      :value-label="labelValue"
    />
  </div>
</template>

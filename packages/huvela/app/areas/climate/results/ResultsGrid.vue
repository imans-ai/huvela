<script setup lang="ts">
/**
 * The results heatmap: groups as rows (each Reporting Group under its unit), Themes and eNPS as
 * columns, on fixed favourability bins (under 50, 50 to 64, 65 to 74, 75 and over; eNPS under 0, 0
 * to 19, 20 to 39, 40 and over) with the number always printed, on the sequential palette, never
 * red against green. In "difference" mode a cell prints its difference from the Organization total.
 * A hidden or empty cell reads "—, fewer than {minimum} answers", an eNPS under 10 answers reads
 * its three bands only, and a Theme the Round did not ask "not asked". Each cell's popover gives
 * the value in words, the change since the previous Round (greyed as a small change) and the
 * difference from the total. The grid is an accessible table and a list on a phone (`HeatGrid`).
 */
import { computed } from 'vue';
import { type HeatGridAxis, type HeatGridCell, type HeatGridState, HeatGrid, binOf, binRanges, binToken, defineBins } from '../../../kernel/visual';
import { ENPS_COLUMN, ENPS_THRESHOLDS, FAVOURABILITY_THRESHOLDS, type MetricView, type ResultRowView, type ThemeRef, cellNumber, signed } from './model';
import { useResultsText } from './text';

const props = defineProps<{
  rows: readonly ResultRowView[];
  themes: readonly ThemeRef[];
  enpsAsked: boolean;
  mode: 'value' | 'difference';
  caption: string;
}>();

const { t } = useI18n();
const text = useResultsText();

const FAVOURABILITY = defineBins([...FAVOURABILITY_THRESHOLDS]);
const ENPS = defineBins([...ENPS_THRESHOLDS]);
const DIFFERENCE = defineBins([-10, -3, 3, 10]);

const columns = computed<HeatGridAxis[]>(() => [
  ...props.themes.map(theme => ({ key: theme.code, label: text.themeName(theme.code, props.themes) })),
  ...(props.enpsAsked ? [{ key: ENPS_COLUMN, label: text.themeName(ENPS_COLUMN, props.themes) }] : []),
]);

const axisRows = computed<HeatGridAxis[]>(() => props.rows.map(row => ({ key: row.key, label: text.groupText(row.labels) })));

const states = computed<Record<string, HeatGridState>>(() => ({
  bands: { label: t('huvela.climate.results.grid.bands_only'), icon: 'i-lucide-chart-no-axes-column' },
  not_asked: { label: t('huvela.climate.results.metric.not_asked'), icon: 'i-lucide-minus' },
  no_total: { label: t('huvela.climate.results.grid.no_total'), icon: 'i-lucide-circle-slash' },
}));

const metricOf = (row: ResultRowView, column: string): MetricView => (column === ENPS_COLUMN ? row.enps : row.themes[column] ?? { state: 'not_asked' });

const cells = computed<HeatGridCell[]>(() => props.rows.flatMap(row => columns.value.map((column): HeatGridCell => {
  const metric = metricOf(row, column.key);
  const base = { row: row.key, column: column.key };
  if (metric.state === 'hidden') return { ...base, hiddenReason: t('huvela.climate.results.metric.hidden', { minimum: metric.minimum }) };
  if (metric.state === 'not_asked') return { ...base, state: 'not_asked' };
  if (metric.state === 'bands') return { ...base, state: 'bands' };
  const value = cellNumber(metric, props.mode);
  if (value === null) return { ...base, state: 'no_total' };
  const bins = props.mode === 'difference' ? DIFFERENCE : column.key === ENPS_COLUMN ? ENPS : FAVOURABILITY;
  return { ...base, value, bin: binOf(value, bins) ?? undefined };
})));

const legend = computed(() => {
  const bins = props.mode === 'difference' ? DIFFERENCE : FAVOURABILITY;
  return binRanges(bins).map(range => ({
    bin: range.bin,
    token: binToken(range.bin, bins.thresholds.length + 1),
    label: range.from === null
      ? t('huvela.climate.results.legend.below', { value: props.mode === 'difference' ? signed(range.to ?? 0) : range.to ?? 0 })
      : range.to === null
        ? t('huvela.climate.results.legend.from', { value: props.mode === 'difference' ? signed(range.from) : range.from })
        : t('huvela.climate.results.legend.between', { from: props.mode === 'difference' ? signed(range.from) : range.from, to: props.mode === 'difference' ? signed(range.to - 1) : range.to - 1 }),
  }));
});

const formatValue = (value: number) => (props.mode === 'difference' ? signed(value) : String(value));

const rowByKey = computed(() => new Map(props.rows.map(row => [row.key, row])));

/** The minimum a hidden cell names. */
function minimumOf(rowKey: string, column: string): number {
  const row = rowByKey.value.get(rowKey);
  const metric = row ? metricOf(row, column) : null;
  return metric?.state === 'hidden' ? metric.minimum : 0;
}

function popoverLines(rowKey: string, column: string): string[] {
  const row = rowByKey.value.get(rowKey);
  if (!row) return [];
  const metric = metricOf(row, column);
  const lines = [text.metricText(metric)];
  const delta = text.deltaText(metric);
  if (delta) lines.push(delta);
  else if (row.comparison === 'structure_changed') lines.push(t('huvela.climate.results.comparison.structure_changed'));
  else if (row.comparison === 'no_comparison') lines.push(t('huvela.climate.results.comparison.no_comparison'));
  if (metric.state === 'value' && metric.vsTotal !== null) lines.push(t('huvela.climate.results.vs_total', { points: signed(metric.vsTotal) }));
  if (row.state === 'shown') lines.push(text.answeredText(row.answered));
  return lines;
}
</script>

<template>
  <div class="flex flex-col gap-3">
    <HeatGrid
      :rows="axisRows"
      :columns="columns"
      :cells="cells"
      :bins="mode === 'difference' ? DIFFERENCE : FAVOURABILITY"
      :states="states"
      :caption="caption"
      :format-value="formatValue"
    >
      <template #cell="{ cell }">
        <span
          v-if="cell.hiddenReason"
          class="text-muted"
        >{{ t('huvela.climate.results.grid.hidden_short', { minimum: minimumOf(cell.row, cell.column) }) }}</span>
        <span
          v-else-if="cell.state"
          class="flex items-center gap-1 text-muted"
        >
          <UIcon
            :name="states[cell.state]?.icon ?? 'i-lucide-minus'"
            class="size-4"
            aria-hidden="true"
          />
          <span>{{ states[cell.state]?.label }}</span>
        </span>
        <span
          v-else
          class="rounded-sm bg-default/80 px-1 font-medium text-highlighted"
        >{{ typeof cell.value === 'number' ? formatValue(cell.value) : '' }}</span>
      </template>
      <template #popover="{ cell, row, column }">
        <p class="font-medium text-highlighted">
          {{ row.label }} · {{ column.label }}
        </p>
        <p
          v-for="line in popoverLines(cell.row, cell.column)"
          :key="line"
        >
          {{ line }}
        </p>
      </template>
    </HeatGrid>
    <ul
      class="flex flex-wrap gap-x-4 gap-y-2 text-sm text-muted"
      :aria-label="t('huvela.climate.results.legend.title')"
    >
      <li
        v-for="entry in legend"
        :key="entry.bin"
        class="flex items-center gap-2"
      >
        <span
          class="size-4 rounded-sm border border-default"
          :style="{ backgroundColor: entry.token }"
          aria-hidden="true"
        />
        <span>{{ entry.label }}</span>
      </li>
    </ul>
  </div>
</template>

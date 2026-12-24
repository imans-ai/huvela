<script setup lang="ts">
/**
 * The one tile component every registered Board renders with: areas ship no charts. A tile over a
 * Metric shows its latest value (`number`), a trend or bars over its buckets through `ChartFrame`
 * with its table twin (`trend`, `bar`), or its cells as rows (`table`); every cell opens the
 * `ExplanationDrawer`, and a cell without a value shows its reason through `SuppressedCell`, never
 * a zero. A tile over Released Cells shows them as their owner released them, with the owner's
 * rule. A tile the viewer cannot evaluate says why, and the others still show.
 */
import { computed, ref } from 'vue';
import { useTimeFormat } from '../time';
import { ChartFrame } from '../visual';
import { formatValue, latestTotal, reasonKey, totalsOf, trendOf } from './cells';
import ExplanationDrawer from './ExplanationDrawer.vue';
import SuppressedCell from './SuppressedCell.vue';
import type { Explanation, MetricCell, TileResult } from './types';

const props = withDefaults(defineProps<{
  tile: TileResult;
  scopeLabel?: string | null;
  /** Names of dimension values (unit ids to unit names), as the page knows them. */
  valueLabel?: (dimension: string, value: string | null) => string;
}>(), { scopeLabel: null, valueLabel: undefined });

const { t, locale } = useI18n();
const time = useTimeFormat();

const drawerOpen = ref(false);
const opened = ref<{ cell: MetricCell; explanation: Explanation } | null>(null);

const evaluation = computed(() => (props.tile.kind === 'metric' ? props.tile.evaluation : null));
const unit = computed(() => evaluation.value?.explanation.formula.unit ?? 'count');

const title = computed(() => {
  if (props.tile.labelKey) return t(props.tile.labelKey);
  if (props.tile.kind === 'metric') return t(props.tile.evaluation.explanation.metric.labelKey);
  return props.tile.key;
});

const latest = computed(() => (evaluation.value ? latestTotal(evaluation.value) : null));
const previous = computed(() => {
  const compared = evaluation.value?.compare;
  return compared ? latestTotal(compared) : null;
});

const valueText = (cell: { value: number | null }) => (cell.value === null ? '' : formatValue(cell.value, unit.value, locale.value));

function bucketLabel(bucket: string): string {
  if (bucket === 'total') return t('huvela.analytics.buckets.total');
  const quarter = /^(\d{4})-Q([1-4])$/.exec(bucket);
  if (quarter) return t('huvela.analytics.buckets.quarter', { quarter: quarter[2]!, year: quarter[1]! });
  const month = /^(\d{4})-(\d{2})$/.exec(bucket);
  if (month) return new Intl.DateTimeFormat(locale.value, { month: 'short', year: 'numeric', timeZone: 'UTC' }).format(new Date(Date.UTC(Number(month[1]), Number(month[2]) - 1, 1)));
  return bucket;
}

const coordinatesText = (cell: MetricCell) => {
  const parts = Object.entries(cell.coordinates).map(([code, value]) => (props.valueLabel ? props.valueLabel(code, value) : value ?? t('huvela.analytics.explanation.unknown_value')));
  return parts.length === 0 ? t('huvela.analytics.tile.total') : parts.join(' · ');
};

const trend = computed(() => (evaluation.value ? trendOf(evaluation.value) : { rows: [], gaps: [] }));
const suppressed = computed(() => trend.value.gaps.map(gap => ({ index: gap.index, key: gap.key, reason: t(reasonKey(gap) ?? 'huvela.analytics.cell_states.unavailable') })));

const tableCells = computed(() => {
  if (!evaluation.value) return [];
  const totals = totalsOf(evaluation.value);
  const multiBucket = totals.length > 1;
  return evaluation.value.cells.map(cell => ({
    cell,
    label: multiBucket ? `${bucketLabel(cell.bucket)} · ${coordinatesText(cell)}` : coordinatesText(cell),
  }));
});

function explain(cell: MetricCell, explanation?: Explanation) {
  const source = explanation ?? evaluation.value?.explanation;
  if (!source) return;
  opened.value = { cell, explanation: source };
  drawerOpen.value = true;
}

const info = computed(() => {
  const explanation = evaluation.value?.explanation;
  if (!explanation) return { measures: '', period: '', excludes: '' };
  return {
    measures: t(explanation.metric.formulaKey),
    period: t('huvela.analytics.tile.period', { from: explanation.period.from, to: explanation.period.to }),
    excludes: explanation.metric.exclusionsKey ? t(explanation.metric.exclusionsKey) : t('huvela.analytics.tile.excludes_nothing'),
  };
});
</script>

<template>
  <section
    class="flex flex-col gap-3 rounded-md border border-default p-4"
    :aria-label="title"
  >
    <header class="flex items-start justify-between gap-2">
      <h3 class="font-medium text-highlighted">
        {{ title }}
      </h3>
      <UBadge
        v-if="latest?.provisional"
        color="neutral"
        variant="subtle"
        icon="i-lucide-hourglass"
        :label="t('huvela.analytics.explanation.provisional')"
      />
    </header>

    <p
      v-if="tile.kind === 'error'"
      class="flex items-center gap-2 text-sm text-muted"
    >
      <UIcon
        name="i-lucide-circle-slash"
        aria-hidden="true"
      />
      {{ t(tile.error.i18nKey) }}
    </p>

    <template v-else-if="tile.kind === 'released'">
      <ul class="flex flex-col divide-y divide-default">
        <li
          v-for="cell in tile.cells.cells"
          :key="cell.key"
          class="flex min-h-12 items-center justify-between gap-3 py-2 text-sm"
        >
          <span>{{ Object.values(cell.coordinates).filter((item) => item !== null).join(' · ') || t('huvela.analytics.tile.total') }}</span>
          <span
            v-if="cell.state === 'value' && cell.value !== null"
            class="font-medium text-highlighted"
          >{{ formatValue(cell.value, 'count', locale) }}</span>
          <SuppressedCell
            v-else
            compact
            :state="cell.state"
            :reason="cell.reason"
          />
        </li>
      </ul>
      <p class="text-xs text-muted">
        {{ t(tile.cells.ruleKey) }}
      </p>
    </template>

    <template v-else-if="evaluation">
      <p class="text-xs text-muted">
        {{ t('huvela.analytics.explanation.calculated_at', { at: time.instant(evaluation.explanation.freshness.calculatedAt) }) }}
      </p>
      <div
        v-if="tile.display === 'number' && latest"
        class="flex flex-col gap-1"
      >
        <UButton
          color="neutral"
          variant="ghost"
          class="self-start px-0"
          :aria-label="t('huvela.analytics.tile.explain_value', { metric: title })"
          @click="latest && explain(latest)"
        >
          <span
            v-if="latest.state === 'value'"
            class="text-3xl font-semibold text-highlighted"
          >{{ valueText(latest) }}</span>
          <SuppressedCell
            v-else
            :state="latest.state"
            :reason="latest.reason"
          />
        </UButton>
        <p
          v-if="previous && evaluation.compare"
          class="text-sm text-muted"
        >
          <template v-if="previous.state === 'value'">
            {{ t('huvela.analytics.tile.compared', { value: valueText(previous) }) }}
          </template>
          <SuppressedCell
            v-else
            compact
            :state="previous.state"
            :reason="previous.reason"
          />
        </p>
      </div>

      <template v-else-if="tile.display === 'trend' || tile.display === 'bar'">
        <ChartFrame
          :type="tile.display === 'bar' ? 'bar' : 'line'"
          :data="trend.rows"
          index="bucket"
          :categories="[{ key: 'value', label: title }]"
          :label="title"
          :info="info"
          :table="{ caption: title, index: t('huvela.analytics.tile.bucket') }"
          :suppressed="suppressed"
          :format="(value: number) => formatValue(value, unit, locale)"
          :format-index="(value: unknown) => bucketLabel(String(value))"
          :height="160"
        />
        <div class="flex flex-wrap gap-2">
          <UButton
            v-for="cell in totalsOf(evaluation)"
            :key="cell.key"
            color="neutral"
            variant="outline"
            icon="i-lucide-info"
            :label="bucketLabel(cell.bucket)"
            :aria-label="t('huvela.analytics.tile.explain_bucket', { bucket: bucketLabel(cell.bucket) })"
            @click="explain(cell)"
          />
        </div>
      </template>

      <ul
        v-else
        class="flex flex-col divide-y divide-default"
      >
        <li
          v-for="row in tableCells"
          :key="row.cell.key"
        >
          <button
            type="button"
            class="flex min-h-12 w-full items-center justify-between gap-3 py-2 text-left text-sm hover:bg-elevated focus-visible:outline-2 focus-visible:outline-primary"
            :aria-label="t('huvela.analytics.tile.explain_row', { row: row.label })"
            @click="explain(row.cell)"
          >
            <span>{{ row.label }}</span>
            <span
              v-if="row.cell.state === 'value'"
              class="font-medium text-highlighted"
            >{{ valueText(row.cell) }}</span>
            <SuppressedCell
              v-else
              compact
              :state="row.cell.state"
              :reason="row.cell.reason"
            />
          </button>
        </li>
      </ul>
    </template>

    <ExplanationDrawer
      v-model:open="drawerOpen"
      :explanation="opened?.explanation ?? null"
      :cell="opened?.cell ?? null"
      :scope-label="scopeLabel"
      :value-label="valueLabel"
    />
  </section>
</template>

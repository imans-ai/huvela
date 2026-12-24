<script setup lang="ts">
/**
 * The trend of a Series: one line per group the viewer may read across the Series' released Rounds,
 * for one Theme or eNPS at a time, a point only in Rounds where the group was shown (a gap with its
 * reason, never a zero), no headcount. Drawn by `ChartFrame`, whose table twin carries the same
 * numbers.
 */
import { computed, ref } from 'vue';
import { ChartFrame } from '../../../kernel/visual';
import { useTimeFormat } from '../../../kernel/time';
import { ENPS_COLUMN, trendRows } from './model';
import { useSeriesTrend } from './queries';
import { useResultsText } from './text';

const props = defineProps<{ seriesId: string }>();

const { t } = useI18n();
const format = useTimeFormat();
const text = useResultsText();
const trend = useSeriesTrend(() => props.seriesId);
/** How many groups the chart draws at most, beside the total. */
const MAX_LINES = 6;

const metric = ref<string | null>(null);
const metrics = computed(() => {
  const data = trend.data;
  if (!data) return [];
  return [
    ...data.themes.map(theme => ({ value: theme.code, label: text.themeName(theme.code, data.themes) })),
    ...(data.enpsAsked ? [{ value: ENPS_COLUMN, label: text.themeName(ENPS_COLUMN, data.themes) }] : []),
  ];
});
const chosen = computed(() => metric.value ?? metrics.value[0]?.value ?? ENPS_COLUMN);
const lines = computed(() => (trend.data?.lines ?? []).slice(0, MAX_LINES + 1));
const categories = computed(() => lines.value.map(line => ({ key: line.key, label: text.groupText(line.labels) })));
const rows = computed(() => (trend.data ? trendRows(trend.data, chosen.value, lines.value) : []));
const suppressed = computed(() => rows.value.flatMap(row => lines.value
  .filter(line => row[line.key] === null)
  .map(line => ({ index: String(row.round), key: line.key, reason: t('huvela.climate.results.trend.not_shown') }))));
const state = computed(() => (trend.status === 'ready' ? 'ready' : trend.status === 'empty' ? 'empty' : trend.status === 'loading' ? 'loading' : 'error'));
const formatIndex = (value: unknown) => (typeof value === 'string' && value.includes('T') ? format.date(value.slice(0, 10)) : String(value ?? ''));
</script>

<template>
  <section class="flex flex-col gap-3">
    <ImansSectionHeader
      :title="t('huvela.climate.results.trend.title')"
      :description="t('huvela.climate.results.trend.description')"
      :level="2"
    />
    <UFormField
      v-if="metrics.length > 0"
      :label="t('huvela.climate.results.trend.metric')"
      class="max-w-sm"
    >
      <USelect
        :model-value="chosen"
        :items="metrics"
        class="w-full"
        @update:model-value="metric = String($event)"
      />
    </UFormField>
    <ChartFrame
      type="line"
      :data="rows"
      index="round"
      :categories="categories"
      :label="t('huvela.climate.results.trend.title')"
      :info="{ measures: t('huvela.climate.results.trend.measures'), period: t('huvela.climate.results.trend.period'), excludes: t('huvela.climate.results.trend.excludes') }"
      :table="{ caption: t('huvela.climate.results.trend.title'), index: t('huvela.climate.results.trend.round') }"
      :state="state"
      :suppressed="suppressed"
      :format-index="formatIndex"
      :empty="{ title: t('huvela.climate.results.trend.empty_title'), description: t('huvela.climate.results.trend.empty_description') }"
      :error="trend.message"
      @retry="trend.refresh()"
    />
  </section>
</template>

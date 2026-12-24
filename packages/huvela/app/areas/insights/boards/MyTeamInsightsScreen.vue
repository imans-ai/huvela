<script setup lang="ts">
import { computed } from 'vue';
import { HuvelaRegion, useHuvelaQuery } from '../../../kernel/screens';
import { useTimeFormat } from '../../../kernel/time';
import { ChartFrame } from '../../../kernel/visual';

const copy = 'huvela.insights.team';
const metrics = ['headcount', 'fte', 'incoming', 'leaving', 'exits', 'turnover', 'absence_rate', 'overtime', 'hour_bank', 'vacation_risk', 'open_slots', 'time_to_fill', 'engagement'] as const;
type Metric = (typeof metrics)[number];
type TileValue = number | readonly { kind: string; value: number | null }[];
type Tile = { state: 'value'; value: TileValue } | { state: 'suppressed' | 'unavailable'; reason: string };
interface TeamBoard {
  on: string;
  period: { from: string; to: string };
  state: 'empty' | 'ready';
  timeFreshness: { provisional: boolean; calculatedAt: string } | null;
  tiles: Partial<Record<Metric, Tile>>;
  trend: readonly { on: string; headcount: number | null }[];
}

const query = useHuvelaQuery<TeamBoard>('/api/huvela/ui/insights/my-team', { isEmpty: board => board.state === 'empty' });
const { t, n } = useI18n();
const time = useTimeFormat();
const chartLabel = computed(() => t(`${copy}.trend`));
const chartCategories = computed(() => [{ key: 'headcount', label: t(`${copy}.tiles.headcount`) }]);
const dateLabel = (value: unknown) => time.date(String(value ?? ''));
const periodLabel = (period: TeamBoard['period']) => t(`${copy}.window`, { from: time.date(period.from), to: time.date(period.to) });
const tilesOf = (board: TeamBoard) => metrics.flatMap((key) => {
  const tile = board.tiles[key];
  return tile ? [{ key, tile }] : [];
});

function display(value: number, key: Metric): string {
  if (key === 'absence_rate' || key === 'turnover') return n(value, { style: 'percent', maximumFractionDigits: 1 });
  if (key === 'hour_bank' || key === 'overtime') return t(`${copy}.hours`, { value: n(value / 3600, { maximumFractionDigits: 2 }) });
  if (key === 'time_to_fill') return t(`${copy}.days`, { value: n(value) }, value);
  return n(value, { maximumFractionDigits: 2 });
}
</script>

<template>
  <HuvelaRegion
    :query="query"
    :empty="{ icon: 'i-lucide-chart-column', title: t(`${copy}.empty_title`), description: t(`${copy}.empty_description`) }"
  >
    <template #default="{ data }">
      <div class="flex flex-col gap-6">
        <ImansSectionHeader
          :title="t(`${copy}.title`)"
          :description="t(`${copy}.scope`, { date: time.date(data.on) })"
        />
        <ul class="grid gap-3 @3xl:grid-cols-2 @5xl:grid-cols-3">
          <li
            v-for="{ key, tile } in tilesOf(data)"
            :key="key"
          >
            <UCard class="h-full">
              <ImansSectionHeader
                :title="t(`${copy}.tiles.${key}`)"
                :description="key === 'exits' || key === 'turnover' || key === 'time_to_fill' ? periodLabel(data.period) : t(`${copy}.details.${key}`)"
              />
              <div
                v-if="data.timeFreshness && (key === 'absence_rate' || key === 'overtime')"
                class="flex flex-wrap items-center gap-2 text-xs text-muted"
              >
                <UBadge
                  v-if="data.timeFreshness.provisional"
                  color="neutral"
                  variant="subtle"
                  :label="t('huvela.analytics.explanation.provisional')"
                />
                {{ t('huvela.analytics.explanation.calculated_at', { at: time.instant(data.timeFreshness.calculatedAt) }) }}
              </div>
              <template v-if="tile.state === 'value'">
                <div
                  v-if="typeof tile.value === 'number'"
                  class="flex min-h-16 items-center text-xl font-semibold tabular-nums"
                >
                  {{ display(tile.value, key) }}
                </div>
                <dl
                  v-else
                  class="divide-y divide-default"
                >
                  <div
                    v-for="row in tile.value"
                    :key="row.kind"
                    class="flex min-h-16 items-center justify-between gap-3"
                  >
                    <dt>{{ t(`huvela.people.relationships_core.kinds.${row.kind}`) }}</dt>
                    <dd class="font-semibold tabular-nums">
                      {{ row.value === null ? t(`${copy}.reasons.no_observations`) : display(row.value, key) }}
                    </dd>
                  </div>
                </dl>
              </template>
              <p
                v-else
                class="flex min-h-16 items-center text-sm text-muted"
              >
                {{ t(`${copy}.reasons.${tile.reason}`) }}
              </p>
            </UCard>
          </li>
        </ul>
        <UCard>
          <ImansSectionHeader :title="chartLabel" />
          <ChartFrame
            :data="data.trend.map((point) => ({ ...point }))"
            :label="chartLabel"
            index="on"
            :categories="chartCategories"
            :info="{ measures: t(`${copy}.details.headcount`), period: periodLabel(data.period), excludes: t(`${copy}.trend_excludes`) }"
            :table="{ caption: chartLabel, index: t(`${copy}.date`) }"
            :format-index="dateLabel"
            :suppressed="data.trend.filter((point) => point.headcount === null).map((point) => ({ index: point.on, reason: t(`${copy}.reasons.history_incomplete`) }))"
            table-open
          />
        </UCard>
      </div>
    </template>
  </HuvelaRegion>
</template>

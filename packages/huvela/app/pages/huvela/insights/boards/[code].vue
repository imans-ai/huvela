<script setup lang="ts">
import { MetricTile, ProjectionTile, type BoardResult, type Projection } from '../../../../kernel/analytics';
import { HuvelaRegion, useHuvelaQuery } from '../../../../kernel/screens';

definePageMeta({
  layout: 'shell',
  section: 'insights',
  breadcrumb: [{ labelKey: 'huvela.insights.nav.landing', to: '/huvela/insights' }],
  permission: 'huvela.insights.view',
});

const { t, n } = useI18n();
const route = useRoute();
type HeadcountBridge = Record<'opening' | 'hires' | 'exits' | 'inbound' | 'outbound' | 'otherChanges' | 'closing', number> & { balanced: boolean };
const executive = computed(() => route.params.code === 'executive');
const board = useHuvelaQuery<BoardResult & { reconciliation: HeadcountBridge | null; projections: readonly Projection[] }>(() => `/api/huvela/ui/insights/boards/${encodeURIComponent(String(route.params.code))}`);
const terms = ['opening', 'hires', 'exits', 'inbound', 'outbound', 'otherChanges', 'closing'] as const;
const labelOf = (dimension: string, value: string | null) => (dimension === 'kind' && value ? t(`huvela.insights.boards.kinds.${value}`) : value ?? t('huvela.analytics.explanation.unknown_value'));
const projectionTitle = (metric: string) => t(`huvela.insights.boards.projections.metrics.${metric.split('.')[1]}`);
</script>

<template>
  <ImansPage
    id="huvela-insights-board"
    width="full"
  >
    <template #intro>
      <ImansPageIntro
        icon="i-lucide-chart-line"
        :title="t(executive ? 'huvela.insights.boards.executive' : 'huvela.insights.boards.hr')"
        :description="t(executive ? 'huvela.insights.boards.executive_intro' : 'huvela.insights.boards.history')"
      />
    </template>
    <HuvelaRegion :query="board">
      <template #default="{ data }">
        <section
          v-if="!executive"
          class="mb-4 space-y-3 rounded-md border border-default p-4"
        >
          <h2 class="font-medium text-highlighted">
            {{ t('huvela.insights.boards.reconciliation.title') }}
          </h2>
          <template v-if="data.reconciliation">
            <dl class="grid grid-cols-2 gap-3 @3xl:grid-cols-4">
              <div
                v-for="term in terms"
                :key="term"
              >
                <dt class="text-sm text-muted">
                  {{ t(`huvela.insights.boards.reconciliation.${term}`) }}
                </dt>
                <dd class="font-medium tabular-nums">
                  {{ n(data.reconciliation[term]) }}
                </dd>
              </div>
            </dl>
            <p class="text-sm text-muted">
              {{ t('huvela.insights.boards.reconciliation.formula') }}
              {{ t(data.reconciliation.balanced ? 'huvela.insights.boards.reconciliation.balanced' : 'huvela.insights.boards.reconciliation.unbalanced') }}
            </p>
          </template>
          <p
            v-else
            class="text-sm text-muted"
          >
            {{ t('huvela.insights.boards.reconciliation.unavailable') }}
          </p>
        </section>
        <div class="grid grid-cols-1 items-start gap-4 @3xl:grid-cols-2">
          <MetricTile
            v-for="tile in data.tiles.slice(0, executive ? 3 : undefined)"
            :key="tile.key"
            :tile="tile"
            :value-label="labelOf"
          />
          <ProjectionTile
            v-for="projection in data.projections"
            :key="`${projection.metric}:${projection.method}`"
            :projection="projection"
            :title="projectionTitle(projection.metric)"
          />
          <MetricTile
            v-for="tile in executive ? data.tiles.slice(3) : []"
            :key="tile.key"
            :tile="tile"
          />
        </div>
      </template>
    </HuvelaRegion>
  </ImansPage>
</template>

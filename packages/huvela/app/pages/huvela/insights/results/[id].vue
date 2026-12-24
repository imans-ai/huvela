<script setup lang="ts">
import type { Evaluation } from '../../../../kernel/analytics';
import { ExplorerResults, FigureMemory, type OfficialFigure } from '../../../../areas/insights';
import { HuvelaRegion, useHuvelaQuery } from '../../../../kernel/screens';

definePageMeta({
  layout: 'shell',
  section: 'insights',
  breadcrumb: [{ labelKey: 'huvela.insights.nav.landing', to: '/huvela/insights' }, { labelKey: 'huvela.insights.breadcrumbs.result' }],
  permission: 'huvela.insights.view',
});

const { t } = useI18n();
const route = useRoute();
const result = useHuvelaQuery<{ calculatedAt: string; officialFigure: OfficialFigure | null; evaluations: Evaluation[] }>(() => `/api/huvela/ui/insights/results/${String(route.params.id)}`);
</script>

<template>
  <ImansPage
    id="huvela-insights-results-id"
    width="full"
  >
    <HuvelaRegion :query="result">
      <template #default="{ data }">
        <ImansSectionHeader
          :title="t('huvela.insights.figures.stored')"
          :description="data.calculatedAt"
        />
        <FigureMemory
          v-if="data.officialFigure"
          :figure="data.officialFigure"
        />
        <ExplorerResults
          v-else
          :result="{ display: 'table', series: data.evaluations.map((current) => ({ metric: current.explanation.metric.code, current, comparison: current.compare })) }"
        />
      </template>
    </HuvelaRegion>
  </ImansPage>
</template>

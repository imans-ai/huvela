<script setup lang="ts">
import { WorkforceScreen } from '../../../areas/insights';

definePageMeta({
  layout: 'shell',
  section: 'insights',
  breadcrumb: [{ labelKey: 'huvela.insights.nav.landing', to: '/huvela/insights' }, { labelKey: 'huvela.insights.nav.workforce' }],
  permission: 'huvela.insights.workforce_view',
});

const { t } = useI18n();
</script>

<template>
  <ImansPage
    id="huvela-insights-workforce"
    width="full"
  >
    <template #intro>
      <ImansPageIntro
        icon="i-lucide-chart-no-axes-combined"
        :title="t('huvela.insights.nav.workforce')"
        :description="t('huvela.insights.workforce.intro')"
      />
    </template>
    <WorkforceScreen />
  </ImansPage>
</template>

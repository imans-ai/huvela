<script setup lang="ts">
import { SchedulesScreen } from '../../../../areas/insights';

definePageMeta({
  layout: 'shell',
  section: 'insights',
  breadcrumb: [{ labelKey: 'huvela.insights.nav.landing', to: '/huvela/insights' }, { labelKey: 'huvela.insights.nav.alerts' }],
  permission: 'huvela.insights.alerts_manage',
});

const { t } = useI18n();
</script>

<template>
  <ImansPage
    id="huvela-insights-alerts"
    width="full"
  >
    <template #intro>
      <ImansPageIntro
        icon="i-lucide-bell-ring"
        :title="t('huvela.insights.nav.alerts')"
        description=""
      />
    </template>
    <SchedulesScreen kind="alerts" />
  </ImansPage>
</template>

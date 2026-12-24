<script setup lang="ts">
import { SchedulesScreen } from '../../../areas/insights';

definePageMeta({
  layout: 'shell',
  section: 'insights',
  breadcrumb: [{ labelKey: 'huvela.insights.nav.landing', to: '/huvela/insights' }, { labelKey: 'huvela.insights.deliveries.title' }],
  permission: 'huvela.insights.explore',
});
const { t } = useI18n();
</script>

<template>
  <ImansPage
    id="huvela-insights-deliveries"
    width="full"
  >
    <template #intro>
      <ImansPageIntro
        icon="i-lucide-clock"
        :title="t('huvela.insights.deliveries.title')"
        description=""
      />
    </template>
    <SchedulesScreen kind="deliveries" />
  </ImansPage>
</template>

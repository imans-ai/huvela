<script setup lang="ts">
import { AdaptationQueue, HealthQueueFooter, useAdaptationQueue } from '../../../../areas/occupational-health';

definePageMeta({
  layout: 'shell',
  section: 'administration',
  breadcrumb: [{ labelKey: 'huvela.occupational_health.nav.exams', to: '/huvela/health/exams' }, { labelKey: 'huvela.occupational_health.nav.adaptation' }],
  permission: 'huvela.occupational_health.adaptation_manage',
});

const queue = useAdaptationQueue();
</script>

<template>
  <ImansPage
    id="huvela-health-adaptation"
    width="full"
  >
    <AdaptationQueue :queue="queue" />
    <template #footer>
      <HealthQueueFooter :queue="queue" />
    </template>
  </ImansPage>
</template>

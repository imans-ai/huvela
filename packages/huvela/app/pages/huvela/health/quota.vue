<script setup lang="ts">
import { HealthEvidenceQueue, HealthQueueFooter, useQuotaQueue } from '../../../areas/occupational-health';

definePageMeta({
  layout: 'shell',
  section: 'administration',
  breadcrumb: [{ labelKey: 'huvela.occupational_health.nav.exams', to: '/huvela/health/exams' }, { labelKey: 'huvela.occupational_health.nav.quota' }],
  permission: 'huvela.occupational_health.quota_assess',
});

const queue = useQuotaQueue();
</script>

<template>
  <ImansPage
    id="huvela-health-quota"
    width="full"
  >
    <HealthEvidenceQueue
      :queue="queue"
      mode="quota"
    />
    <template #footer>
      <HealthQueueFooter :queue="queue" />
    </template>
  </ImansPage>
</template>

<script setup lang="ts">
import { HealthEvidenceQueue, HealthQueueFooter, useDeterminationQueue } from '../../../areas/occupational-health';

definePageMeta({
  layout: 'shell',
  section: 'administration',
  breadcrumb: [{ labelKey: 'huvela.occupational_health.nav.exams', to: '/huvela/health/exams' }, { labelKey: 'huvela.occupational_health.nav.determinations' }],
  permission: 'huvela.occupational_health.determine',
});

const queue = useDeterminationQueue();
</script>

<template>
  <ImansPage
    id="huvela-health-determinations"
    width="full"
  >
    <HealthEvidenceQueue
      :queue="queue"
      mode="determinations"
    />
    <template #footer>
      <HealthQueueFooter :queue="queue" />
    </template>
  </ImansPage>
</template>

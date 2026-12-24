<script setup lang="ts">
import { AccommodationEditor } from '../../../../areas/occupational-health';

definePageMeta({
  layout: 'shell',
  section: 'administration',
  breadcrumb: [{ labelKey: 'huvela.occupational_health.nav.exams', to: '/huvela/health/exams' }, { labelKey: 'huvela.occupational_health.nav.adaptation', to: '/huvela/health/adaptation' }, { labelKey: 'huvela.occupational_health.breadcrumbs.plan' }],
  permission: 'huvela.occupational_health.adaptation_manage',
});

const route = useRoute();
</script>

<template>
  <ImansPage
    id="huvela-health-adaptation-id"
    width="full"
  >
    <AccommodationEditor
      :key="String(route.params.id)"
      :plan-id="String(route.params.id)"
    />
  </ImansPage>
</template>

<script setup lang="ts">
import { computed } from 'vue';
import { ClimatePlan } from '../../../../areas/climate';

definePageMeta({
  layout: 'shell',
  section: 'talent',
  breadcrumb: [{ labelKey: 'huvela.climate.nav.plans', to: '/huvela/climate/plans' }, { labelKey: 'huvela.climate.breadcrumbs.plan' }],
  permission: 'huvela.self.use',
});

const route = useRoute();
const planId = computed(() => String(route.params.id));
</script>

<template>
  <ImansPage
    id="huvela-climate-plans-id"
    width="full"
  >
    <ClimatePlan :plan-id="planId" />
  </ImansPage>
</template>

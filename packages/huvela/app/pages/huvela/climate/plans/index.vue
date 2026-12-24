<script setup lang="ts">
import { ActionPlansList } from '../../../../kernel/action-plans';

definePageMeta({
  layout: 'shell',
  section: 'talent',
  breadcrumb: [{ labelKey: 'huvela.climate.nav.plans' }],
  permission: 'huvela.climate_plans.team',
});
</script>

<template>
  <ImansPage
    id="huvela-climate-plans"
    width="full"
  >
    <ActionPlansList :origins="['climate.round_finding']" />
  </ImansPage>
</template>

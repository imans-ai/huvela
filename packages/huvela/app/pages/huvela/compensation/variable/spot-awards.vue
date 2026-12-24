<script setup lang="ts">
import { VariableWorkspace } from '../../../../areas/compensation';
/**
 * Spot-award budgets and nominations (`/huvela/compensation/variable/spot-awards`).
 */
definePageMeta({
  layout: 'shell',
  section: 'compensation',
  breadcrumb: [{ labelKey: 'huvela.compensation.nav.overview', to: '/huvela/compensation' }, { labelKey: 'huvela.compensation.nav.spot_awards' }],
  permission: 'huvela.variable_pay.manage',
});
</script>

<template>
  <ImansPage
    id="huvela-compensation-spot-awards"
    width="full"
  >
    <VariableWorkspace mode="spot" />
  </ImansPage>
</template>

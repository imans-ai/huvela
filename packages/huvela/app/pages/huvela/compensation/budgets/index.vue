<script setup lang="ts">
import { BudgetScreen } from '../../../../areas/compensation';

definePageMeta({
  layout: 'shell',
  section: 'compensation',
  breadcrumb: [{ labelKey: 'huvela.compensation.nav.overview', to: '/huvela/compensation' }, { labelKey: 'huvela.compensation.nav.budgets' }],
  permission: 'huvela.people_budget_plan.view',
});
</script>

<template>
  <ImansPage
    id="huvela-compensation-budgets"
    width="full"
  >
    <BudgetScreen />
  </ImansPage>
</template>

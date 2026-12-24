<script setup lang="ts">
import { BudgetScreen } from '../../../../areas/compensation';

definePageMeta({
  layout: 'shell',
  section: 'compensation',
  breadcrumb: [{ labelKey: 'huvela.compensation.nav.overview', to: '/huvela/compensation' }, { labelKey: 'huvela.compensation.nav.budgets', to: '/huvela/compensation/budgets' }, { labelKey: 'huvela.compensation.breadcrumbs.budget' }],
  permission: 'huvela.people_budget_plan.view',
});

const route = useRoute();
</script>

<template>
  <ImansPage
    id="huvela-compensation-budget"
    width="full"
  >
    <BudgetScreen :version-id="String(route.params.id)" />
  </ImansPage>
</template>

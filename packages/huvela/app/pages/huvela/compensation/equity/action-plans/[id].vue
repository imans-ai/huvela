<script setup lang="ts">
import { ActionPlanView } from '../../../../../kernel/action-plans';
/**
 * One Action Plan (`/huvela/compensation/equity/action-plans/[id]`).
 */
definePageMeta({
  layout: 'shell',
  section: 'compensation',
  breadcrumb: [{ labelKey: 'huvela.compensation.nav.overview', to: '/huvela/compensation' }, { labelKey: 'huvela.compensation.nav.equity', to: '/huvela/compensation/equity' }, { labelKey: 'huvela.compensation.breadcrumbs.action_plan' }],
  permission: 'huvela.pay_equity.run',
});

const route = useRoute();
</script>

<template>
  <ImansPage
    id="huvela-compensation-action-plan"
    width="full"
  >
    <ActionPlanView :plan-id="String(route.params.id)" />
  </ImansPage>
</template>

<script setup lang="ts">
import { computed } from 'vue';
import { InsightPlan } from '../../../../areas/insights';

definePageMeta({
  layout: 'shell',
  section: 'insights',
  breadcrumb: [{ labelKey: 'huvela.insights.nav.landing', to: '/huvela/insights' }, { labelKey: 'huvela.insights.nav.action_plans', to: '/huvela/insights/action-plans' }, { labelKey: 'huvela.insights.breadcrumbs.action_plan' }],
  permission: 'huvela.insights.view',
});

const route = useRoute();
const planId = computed(() => String(route.params.id));
</script>

<template>
  <ImansPage
    id="huvela-insights-action-plans-id"
    width="full"
  >
    <InsightPlan :plan-id="planId" />
  </ImansPage>
</template>

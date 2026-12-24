<script setup lang="ts">
/**
 * Indicators and their series (`/huvela/goals/indicators`).
 */
import { IndicatorScreen } from '../../../../areas/goals';

definePageMeta({
  layout: 'shell',
  section: 'talent',
  breadcrumb: [{ labelKey: 'huvela.goals.nav.goals', to: '/huvela/goals' }, { labelKey: 'huvela.goals.nav.indicators' }],
  permission: 'huvela.goals.use',
});
</script>

<template>
  <ImansPage
    id="huvela-goals-indicators"
    width="full"
  >
    <IndicatorScreen />
  </ImansPage>
</template>

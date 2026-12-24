<script setup lang="ts">
/**
 * One Indicator and its Readings (`/huvela/goals/indicators/[id]`).
 */
import { IndicatorScreen } from '../../../../areas/goals';

definePageMeta({
  layout: 'shell',
  section: 'talent',
  breadcrumb: [{ labelKey: 'huvela.goals.nav.goals', to: '/huvela/goals' }, { labelKey: 'huvela.goals.nav.indicators', to: '/huvela/goals/indicators' }, { labelKey: 'huvela.goals.breadcrumbs.indicator' }],
  permission: 'huvela.goals.use',
});

const route = useRoute();
</script>

<template>
  <ImansPage
    id="huvela-goals-indicators-id"
    width="full"
  >
    <IndicatorScreen :indicator-id="String(route.params.id)" />
  </ImansPage>
</template>

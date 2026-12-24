<script setup lang="ts">
import { PinboardScreen } from '../../../../areas/insights';

definePageMeta({
  layout: 'shell',
  section: 'insights',
  breadcrumb: [{ labelKey: 'huvela.insights.nav.landing', to: '/huvela/insights' }, { labelKey: 'huvela.insights.nav.views', to: '/huvela/insights/views' }, { labelKey: 'huvela.insights.explorer.pinboards' }],
  permission: 'huvela.insights.explore',
});

const route = useRoute();
</script>

<template>
  <ImansPage
    id="huvela-insights-pinboards-id"
    width="full"
  >
    <PinboardScreen :id="String(route.params.id ?? '')" />
  </ImansPage>
</template>

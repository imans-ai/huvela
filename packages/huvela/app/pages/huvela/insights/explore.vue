<script setup lang="ts">
import { ExplorerScreen } from '../../../areas/insights';

definePageMeta({
  layout: 'shell',
  section: 'insights',
  breadcrumb: [{ labelKey: 'huvela.insights.nav.landing', to: '/huvela/insights' }, { labelKey: 'huvela.insights.nav.explore' }],
  permission: 'huvela.insights.explore',
});
</script>

<template>
  <ImansPage
    id="huvela-insights-explore"
    width="full"
  >
    <ExplorerScreen />
  </ImansPage>
</template>

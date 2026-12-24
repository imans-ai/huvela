<script setup lang="ts">
import { SavedViewsScreen } from '../../../../areas/insights';

definePageMeta({
  layout: 'shell',
  section: 'insights',
  breadcrumb: [{ labelKey: 'huvela.insights.nav.landing', to: '/huvela/insights' }, { labelKey: 'huvela.insights.nav.views' }],
  permission: 'huvela.insights.explore',
});
</script>

<template>
  <ImansPage
    id="huvela-insights-views"
    width="full"
  >
    <SavedViewsScreen />
  </ImansPage>
</template>

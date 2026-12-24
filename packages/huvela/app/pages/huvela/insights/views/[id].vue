<script setup lang="ts">
import { SavedViewScreen } from '../../../../areas/insights';

definePageMeta({
  layout: 'shell',
  section: 'insights',
  breadcrumb: [{ labelKey: 'huvela.insights.nav.landing', to: '/huvela/insights' }, { labelKey: 'huvela.insights.nav.views', to: '/huvela/insights/views' }, { labelKey: 'huvela.insights.breadcrumbs.view' }],
  permission: 'huvela.insights.explore',
});

const route = useRoute();
</script>

<template>
  <ImansPage
    id="huvela-insights-views-id"
    width="full"
  >
    <SavedViewScreen :id="String(route.params.id ?? '')" />
  </ImansPage>
</template>

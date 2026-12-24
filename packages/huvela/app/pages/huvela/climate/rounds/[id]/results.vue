<script setup lang="ts">
/**
 * A Round's results: overview, heatmap and trend (`/huvela/climate/rounds/[id]/results`).
 */
import { ResultsScreen } from '../../../../../areas/climate';

definePageMeta({
  layout: 'shell',
  section: 'talent',
  breadcrumb: [{ labelKey: 'huvela.climate.nav.surveys', to: '/huvela/climate/surveys' }, { labelKey: 'huvela.climate.breadcrumbs.round' }, { labelKey: 'huvela.climate.breadcrumbs.results' }],
  permission: 'huvela.climate_results.read',
});

const route = useRoute();
</script>

<template>
  <ImansPage
    id="huvela-climate-rounds-id-results"
    width="full"
  >
    <ResultsScreen :round-id="String(route.params.id)" />
  </ImansPage>
</template>

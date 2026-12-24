<script setup lang="ts">
import { MyTeamInsightsScreen } from '../../../areas/insights';

definePageMeta({
  layout: 'shell',
  breadcrumb: [{ labelKey: 'huvela.nav.sections.team', to: '/huvela/team' }, { labelKey: 'huvela.insights.nav.team_insights' }],
  permission: 'huvela.team.use',
});
</script>

<template>
  <ImansPage
    id="huvela-team-insights"
    width="full"
  >
    <MyTeamInsightsScreen />
  </ImansPage>
</template>

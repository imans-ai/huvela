<script setup lang="ts">
/**
 * Onboardings, offboardings and moves of my reports (`/huvela/team/journeys`): released Journeys
 * only, with their Phase, progress and overdue Tasks. The buddy, brief, Check-ins and Work
 * Hand-over join with their groups.
 */
import { TeamJourneys } from '../../../../areas/journeys';

definePageMeta({
  layout: 'shell',
  breadcrumb: [{ labelKey: 'huvela.nav.sections.team', to: '/huvela/team' }, { labelKey: 'huvela.journeys.nav.team_journeys' }],
  permission: 'huvela.team.use',
});
</script>

<template>
  <ImansPage
    id="huvela-team-journeys"
    width="medium"
  >
    <TeamJourneys />
  </ImansPage>
</template>

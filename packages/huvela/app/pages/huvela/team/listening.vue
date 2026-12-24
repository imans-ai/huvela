<script setup lang="ts">
/**
 * The results of the groups I head today (`/huvela/team/listening`).
 */
import { TeamListeningScreen } from '../../../areas/climate';

definePageMeta({
  layout: 'shell',
  breadcrumb: [{ labelKey: 'huvela.nav.sections.team', to: '/huvela/team' }, { labelKey: 'huvela.climate.nav.team_listening' }],
  permission: 'huvela.climate_results.team',
});
</script>

<template>
  <ImansPage
    id="huvela-team-listening"
    width="full"
  >
    <TeamListeningScreen />
  </ImansPage>
</template>

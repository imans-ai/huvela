<script setup lang="ts">
/**
 * My team › Team competencies (`/huvela/team/competencies`): the team matrix of my current reports
 * and the direct assessments I record from it. No totals, no ranking, no export.
 */
import { TeamMatrix } from '../../../areas/competencies';

definePageMeta({
  layout: 'shell',
  breadcrumb: [{ labelKey: 'huvela.nav.sections.team', to: '/huvela/team' }, { labelKey: 'huvela.competencies.nav.team_competencies' }],
  permission: 'huvela.team.use',
});
</script>

<template>
  <ImansPage
    id="huvela-team-competencies"
    width="full"
  >
    <TeamMatrix />
  </ImansPage>
</template>

<script setup lang="ts">
/**
 * Team goals (`/huvela/team/goals`): one row per report with what needs attention, ordered by what
 * needs action and never by progress; unit goals I am Accountable for; the worklist of hand-over
 * notes and goals to review after a change.
 */
import { TeamGoalsScreen } from '../../../areas/goals';

definePageMeta({
  layout: 'shell',
  breadcrumb: [{ labelKey: 'huvela.nav.sections.team', to: '/huvela/team' }, { labelKey: 'huvela.goals.nav.team_goals' }],
  permission: 'huvela.team.use',
});
</script>

<template>
  <ImansPage
    id="huvela-team-goals"
    width="medium"
  >
    <TeamGoalsScreen />
  </ImansPage>
</template>

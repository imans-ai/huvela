<script setup lang="ts">
import { VariableWorkspace } from '../../../areas/compensation';
/**
 * Spot nominations and the remaining budget (`/huvela/team/spot-awards`).
 */
definePageMeta({
  layout: 'shell',
  breadcrumb: [{ labelKey: 'huvela.nav.sections.team', to: '/huvela/team' }, { labelKey: 'huvela.compensation.nav.team_spot_awards' }],
  permission: 'huvela.variable_pay.nominate',
});
</script>

<template>
  <ImansPage
    id="huvela-team-spot-awards"
    width="medium"
  >
    <VariableWorkspace mode="team" />
  </ImansPage>
</template>

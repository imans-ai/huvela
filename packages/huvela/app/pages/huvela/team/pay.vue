<script setup lang="ts">
/**
 * My team's pay (`/huvela/team/pay`): my reports' ranges where shared with managers. The body is
 * the `structures` group's `TeamPayScreen`.
 */
import { TeamPayScreen } from '../../../areas/compensation';

definePageMeta({
  layout: 'shell',
  breadcrumb: [{ labelKey: 'huvela.nav.sections.team', to: '/huvela/team' }, { labelKey: 'huvela.compensation.nav.team_pay' }],
  permission: 'huvela.team.use',
});
</script>

<template>
  <ImansPage
    id="huvela-team-pay"
    width="medium"
  >
    <TeamPayScreen />
  </ImansPage>
</template>

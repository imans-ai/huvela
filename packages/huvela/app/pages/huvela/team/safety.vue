<script setup lang="ts">
import { TeamSafety } from '../../../areas/occupational-health';
import { TeamAuthorizations } from '../../../areas/safety';

definePageMeta({
  layout: 'shell',
  breadcrumb: [{ labelKey: 'huvela.nav.sections.team', to: '/huvela/team' }, { labelKey: 'huvela.safety.nav.team_safety' }],
  permission: 'huvela.team.use',
});
</script>

<template>
  <ImansPage
    id="huvela-team-safety"
    width="full"
  >
    <TeamSafety />
    <TeamAuthorizations />
  </ImansPage>
</template>

<script setup lang="ts">
/**
 * My own succession proposals and their state, nothing else (`/huvela/team/succession`).
 */
import { SuccessionDesk } from '../../../areas/succession';

definePageMeta({
  layout: 'shell',
  breadcrumb: [{ labelKey: 'huvela.nav.sections.team', to: '/huvela/team' }, { labelKey: 'huvela.succession.nav.team_succession' }],
  permission: 'huvela.succession.propose',
});
</script>

<template>
  <ImansPage
    id="huvela-team-succession"
    width="full"
  >
    <SuccessionDesk view="proposals" />
  </ImansPage>
</template>

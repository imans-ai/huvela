<script setup lang="ts">
import { IssuancePending } from '../../../areas/issuance';

definePageMeta({ layout: 'shell', breadcrumb: [{ labelKey: 'huvela.nav.sections.team', to: '/huvela/team' }, { labelKey: 'huvela.issuance.nav.team_received' }], permission: 'huvela.team.use' });
</script>

<template>
  <ImansPage
    id="huvela-team-received"
    width="medium"
  >
    <IssuancePending team />
  </ImansPage>
</template>

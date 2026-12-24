<script setup lang="ts">
import { CommitteeWorkspace } from '../../../../areas/safety';
/**
 * The committee workspace (`/huvela/safety/committee`).
 */
definePageMeta({
  layout: 'shell',
  section: 'administration',
  breadcrumb: [{ labelKey: 'huvela.safety.nav.overview', to: '/huvela/safety' }, { labelKey: 'huvela.safety.nav.committee' }],
  permission: 'huvela.safety.committee_view',
});
</script>

<template>
  <ImansPage
    id="huvela-safety-committee"
    width="full"
  >
    <CommitteeWorkspace />
  </ImansPage>
</template>

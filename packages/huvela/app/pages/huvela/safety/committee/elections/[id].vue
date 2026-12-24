<script setup lang="ts">
import { CommitteeWorkspace } from '../../../../../areas/safety';
/**
 * One committee election (`/huvela/safety/committee/elections/[id]`).
 */
definePageMeta({
  layout: 'shell',
  section: 'administration',
  breadcrumb: [{ labelKey: 'huvela.safety.nav.overview', to: '/huvela/safety' }, { labelKey: 'huvela.safety.nav.committee', to: '/huvela/safety/committee' }, { labelKey: 'huvela.safety.breadcrumbs.election' }],
  permission: 'huvela.safety.committee_view',
});

const route = useRoute();
</script>

<template>
  <ImansPage
    id="huvela-safety-committee-elections-id"
    width="full"
  >
    <CommitteeWorkspace :election-id="String(route.params.id)" />
  </ImansPage>
</template>

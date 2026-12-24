<script setup lang="ts">
import { CommitteeWorkspace } from '../../../../../areas/safety';
/**
 * One committee meeting (`/huvela/safety/committee/meetings/[id]`).
 */
definePageMeta({
  layout: 'shell',
  section: 'administration',
  breadcrumb: [{ labelKey: 'huvela.safety.nav.overview', to: '/huvela/safety' }, { labelKey: 'huvela.safety.nav.committee', to: '/huvela/safety/committee' }, { labelKey: 'huvela.safety.breadcrumbs.meeting' }],
  permission: 'huvela.safety.committee_view',
});

const route = useRoute();
</script>

<template>
  <ImansPage
    id="huvela-safety-committee-meetings-id"
    width="full"
  >
    <CommitteeWorkspace :meeting-id="String(route.params.id)" />
  </ImansPage>
</template>

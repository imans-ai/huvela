<script setup lang="ts">
import { AlumniList } from '../../../areas/journeys';
/**
 * Alumni Memberships and the export (`/huvela/journeys/alumni`).
 */
definePageMeta({
  layout: 'shell',
  section: 'people',
  breadcrumb: [{ labelKey: 'huvela.journeys.nav.board', to: '/huvela/journeys' }, { labelKey: 'huvela.journeys.nav.alumni' }],
  permission: 'huvela.alumni.manage',
});
</script>

<template>
  <ImansPage
    id="huvela-journeys-alumni"
    width="full"
  >
    <AlumniList />
  </ImansPage>
</template>

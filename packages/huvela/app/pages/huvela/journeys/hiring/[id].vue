<script setup lang="ts">
/**
 * One Hiring Case (`/huvela/journeys/hiring/[id]`): assisted entry and review of its sections, the
 * Hiring Document Kit and its paper signatures, Cleared to Start, formalization and cancellation.
 */
import { HiringCaseView } from '../../../../areas/journeys';

definePageMeta({
  layout: 'shell',
  section: 'people',
  breadcrumb: [{ labelKey: 'huvela.journeys.nav.board', to: '/huvela/journeys' }, { labelKey: 'huvela.journeys.nav.hiring', to: '/huvela/journeys/hiring' }, { labelKey: 'huvela.journeys.breadcrumbs.hiring_case' }],
  permission: 'huvela.hiring.view',
});

const route = useRoute();
</script>

<template>
  <ImansPage
    id="huvela-journeys-hiring-id"
    width="medium"
  >
    <HiringCaseView :case-id="String(route.params.id)" />
  </ImansPage>
</template>

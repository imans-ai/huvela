<script setup lang="ts">
/**
 * One Offboarding Case (`/huvela/journeys/offboarding/[id]`): plan and Notice Record, assessment,
 * Need-to-know List, Communication, Holdings, Work Hand-over, Exit Conversation, Rehire Note and
 * closing.
 */
import { OffboardingCaseView } from '../../../../areas/journeys';

definePageMeta({
  layout: 'shell',
  section: 'people',
  breadcrumb: [{ labelKey: 'huvela.journeys.nav.board', to: '/huvela/journeys' }, { labelKey: 'huvela.journeys.nav.offboarding', to: '/huvela/journeys/offboarding' }, { labelKey: 'huvela.journeys.breadcrumbs.offboarding_case' }],
  permission: 'huvela.offboarding.view',
});

const route = useRoute();
</script>

<template>
  <ImansPage
    id="huvela-journeys-offboarding-id"
    width="medium"
  >
    <OffboardingCaseView :case-id="String(route.params.id)" />
  </ImansPage>
</template>

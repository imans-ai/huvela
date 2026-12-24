<script setup lang="ts">
/**
 * Results others shared with me, for the time they set (`/huvela/me/assessments/shared`).
 */
import { SharedScreen } from '../../../../areas/assessments';

definePageMeta({
  layout: 'shell',
  breadcrumb: [{ labelKey: 'huvela.nav.sections.me', to: '/huvela/me' }, { labelKey: 'huvela.assessments.nav.my_assessments', to: '/huvela/me/assessments' }, { labelKey: 'huvela.assessments.breadcrumbs.shared' }],
  permission: 'huvela.assessments.use',
});
</script>

<template>
  <ImansPage
    id="huvela-me-assessments-shared"
    width="medium"
  >
    <SharedScreen />
  </ImansPage>
</template>

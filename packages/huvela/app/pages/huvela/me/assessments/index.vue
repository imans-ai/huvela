<script setup lang="ts">
/**
 * Self-knowledge: offers, Applications under way, my results and the catalogue
 * (`/huvela/me/assessments`).
 */
import { MyAssessmentsScreen } from '../../../../areas/assessments';

definePageMeta({
  layout: 'shell',
  breadcrumb: [{ labelKey: 'huvela.nav.sections.me', to: '/huvela/me' }, { labelKey: 'huvela.assessments.nav.my_assessments' }],
  permission: 'huvela.assessments.use',
});
</script>

<template>
  <ImansPage
    id="huvela-me-assessments"
    width="medium"
  >
    <MyAssessmentsScreen />
  </ImansPage>
</template>

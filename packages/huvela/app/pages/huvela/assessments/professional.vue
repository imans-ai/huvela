<script setup lang="ts">
/**
 * The professional's worklist: Applications run, Feedback Sessions and classifications
 * (`/huvela/assessments/professional`).
 */
import { ProfessionalScreen } from '../../../areas/assessments';

definePageMeta({
  layout: 'shell',
  section: 'talent',
  breadcrumb: [{ labelKey: 'huvela.assessments.nav.professional' }],
  permission: 'huvela.assessments.apply',
});
</script>

<template>
  <ImansPage
    id="huvela-assessments-professional"
    width="full"
  >
    <ProfessionalScreen />
  </ImansPage>
</template>

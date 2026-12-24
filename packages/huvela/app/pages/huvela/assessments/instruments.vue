<script setup lang="ts">
/**
 * Assessment Instruments with their gates shown as a checklist, and the registered professionals
 * (`/huvela/assessments/instruments`).
 */
import { InstrumentsScreen } from '../../../areas/assessments';

definePageMeta({
  layout: 'shell',
  section: 'talent',
  breadcrumb: [{ labelKey: 'huvela.assessments.nav.instruments' }],
  permission: 'huvela.assessments.manage',
});
</script>

<template>
  <ImansPage
    id="huvela-assessments-instruments"
    width="full"
  >
    <InstrumentsScreen />
  </ImansPage>
</template>

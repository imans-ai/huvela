<script setup lang="ts">
import { WellbeingReports } from '../../../areas/wellbeing';

definePageMeta({
  layout: 'shell',
  section: 'talent',
  breadcrumb: [{ labelKey: 'huvela.wellbeing.reports' }],
  permission: 'huvela.wellbeing.reports',
});
</script>

<template>
  <ImansPage
    id="huvela-wellbeing-reports"
    width="medium"
  >
    <WellbeingReports />
  </ImansPage>
</template>

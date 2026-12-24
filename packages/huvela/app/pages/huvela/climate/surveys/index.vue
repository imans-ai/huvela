<script setup lang="ts">
/**
 * Surveys (`/huvela/climate/surveys`): the list, and a new Survey from a shipped template.
 */
import { SurveysScreen } from '../../../../areas/climate';

definePageMeta({
  layout: 'shell',
  section: 'talent',
  breadcrumb: [{ labelKey: 'huvela.climate.nav.surveys' }],
  permission: 'huvela.climate.view',
});
</script>

<template>
  <ImansPage
    id="huvela-climate-surveys"
    width="wide"
  >
    <SurveysScreen />
  </ImansPage>
</template>

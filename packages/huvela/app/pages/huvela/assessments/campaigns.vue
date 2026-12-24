<script setup lang="ts">
/**
 * Campaigns, with totals only (`/huvela/assessments/campaigns`).
 */
import { CampaignsScreen } from '../../../areas/assessments';

definePageMeta({
  layout: 'shell',
  section: 'talent',
  breadcrumb: [{ labelKey: 'huvela.assessments.nav.campaigns' }],
  permission: 'huvela.assessments.manage',
});
</script>

<template>
  <ImansPage
    id="huvela-assessments-campaigns"
    width="full"
  >
    <CampaignsScreen />
  </ImansPage>
</template>

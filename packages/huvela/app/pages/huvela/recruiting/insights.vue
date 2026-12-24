<script setup lang="ts">
import { RecruitingInsights } from '../../../areas/recruiting';

definePageMeta({
  layout: 'shell',
  section: 'talent',
  breadcrumb: [{ labelKey: 'huvela.recruiting.nav.worklist', to: '/huvela/recruiting' }, { labelKey: 'huvela.recruiting.nav.insights' }],
  permission: 'huvela.recruiting.insights_view',
});
</script>

<template>
  <ImansPage
    id="huvela-recruiting-insights"
    width="full"
  >
    <RecruitingInsights />
  </ImansPage>
</template>

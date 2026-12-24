<script setup lang="ts">
import { QueryLogScreen } from '../../../kernel/analytics';

definePageMeta({
  layout: 'shell',
  section: 'governance',
  breadcrumb: [{ labelKey: 'huvela.nav.sections.governance', to: '/huvela/governance' }, { labelKey: 'huvela.insights.nav.query_log' }],
  permission: 'huvela.insights.audit',
});
</script>

<template>
  <ImansPage
    id="huvela-governance-insights-log"
    width="full"
  >
    <QueryLogScreen />
  </ImansPage>
</template>

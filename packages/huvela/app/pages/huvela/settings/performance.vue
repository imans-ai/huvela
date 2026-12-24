<script setup lang="ts">
import { PerformanceSettingsPanel } from '../../../areas/performance';

definePageMeta({
  layout: 'shell',
  section: 'settings',
  breadcrumb: [{ labelKey: 'huvela.nav.sections.settings', to: '/huvela/settings' }, { labelKey: 'huvela.performance.nav.settings' }],
  permission: 'huvela.performance.configure',
});
</script>

<template>
  <ImansPage
    id="huvela-settings-performance"
    width="full"
  >
    <PerformanceSettingsPanel />
  </ImansPage>
</template>

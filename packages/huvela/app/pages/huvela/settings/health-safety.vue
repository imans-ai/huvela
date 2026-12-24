<script setup lang="ts">
import { HealthSafetySettings } from '../../../areas/safety';

definePageMeta({
  layout: 'shell',
  section: 'settings',
  breadcrumb: [{ labelKey: 'huvela.nav.sections.settings', to: '/huvela/settings' }, { labelKey: 'huvela.safety.nav.settings' }],
  permission: 'huvela.safety.configure',
});
</script>

<template>
  <ImansPage
    id="huvela-settings-health-safety"
    width="full"
  >
    <HealthSafetySettings />
  </ImansPage>
</template>

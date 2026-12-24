<script setup lang="ts">
import { TimeOffSettings } from '../../../areas/time-off';

definePageMeta({
  layout: 'shell',
  section: 'settings',
  breadcrumb: [{ labelKey: 'huvela.nav.sections.settings', to: '/huvela/settings' }, { labelKey: 'huvela.time_off.nav.settings' }],
  permission: 'huvela.time_off.configure',
});
</script>

<template>
  <ImansPage
    id="huvela-settings-time-off"
    width="medium"
  >
    <TimeOffSettings />
  </ImansPage>
</template>

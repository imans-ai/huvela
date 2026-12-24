<script setup lang="ts">
import { TimeSettings } from '../../../areas/worktime';

definePageMeta({
  layout: 'shell',
  section: 'settings',
  breadcrumb: [{ labelKey: 'huvela.worktime.nav.settings' }],
  permission: 'huvela.time.configure',
});
</script>

<template>
  <ImansPage
    id="huvela-settings-time"
    width="full"
  >
    <TimeSettings />
  </ImansPage>
</template>

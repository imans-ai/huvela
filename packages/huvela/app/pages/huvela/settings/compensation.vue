<script setup lang="ts">
import { CompensationSettings } from '../../../areas/compensation';

definePageMeta({
  layout: 'shell',
  section: 'settings',
  breadcrumb: [{ labelKey: 'huvela.nav.sections.settings', to: '/huvela/settings' }, { labelKey: 'huvela.compensation.nav.settings' }],
  permission: 'huvela.compensation.configure',
});
</script>

<template>
  <ImansPage
    id="huvela-settings-compensation"
    width="medium"
  >
    <CompensationSettings />
  </ImansPage>
</template>

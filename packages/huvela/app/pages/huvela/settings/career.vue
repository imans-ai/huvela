<script setup lang="ts">
import { CareerEligibilitySettings } from '../../../areas/career';

definePageMeta({
  layout: 'shell',
  section: 'settings',
  breadcrumb: [{ labelKey: 'huvela.nav.sections.settings', to: '/huvela/settings' }, { labelKey: 'huvela.career.nav.settings' }],
  permission: 'huvela.career.configure',
});
</script>

<template>
  <ImansPage
    id="huvela-settings-career"
    width="full"
  >
    <CareerEligibilitySettings />
  </ImansPage>
</template>

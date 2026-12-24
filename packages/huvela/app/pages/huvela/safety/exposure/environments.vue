<script setup lang="ts">
import { SafetyRegister } from '../../../../areas/safety';
/**
 * Work Environments and mapping rules (`/huvela/safety/exposure/environments`).
 */
definePageMeta({
  layout: 'shell',
  section: 'administration',
  breadcrumb: [{ labelKey: 'huvela.safety.nav.overview', to: '/huvela/safety' }, { labelKey: 'huvela.safety.nav.exposure', to: '/huvela/safety/exposure' }, { labelKey: 'huvela.safety.breadcrumbs.environments' }],
  permission: 'huvela.safety.view',
});
</script>

<template>
  <ImansPage
    id="huvela-safety-exposure-environments"
    width="full"
  >
    <SafetyRegister mode="environments" />
  </ImansPage>
</template>

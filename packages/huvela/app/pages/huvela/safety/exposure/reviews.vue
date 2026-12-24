<script setup lang="ts">
import { SafetyRegister } from '../../../../areas/safety';

definePageMeta({
  layout: 'shell',
  section: 'administration',
  breadcrumb: [{ labelKey: 'huvela.safety.nav.overview', to: '/huvela/safety' }, { labelKey: 'huvela.safety.nav.exposure', to: '/huvela/safety/exposure' }, { labelKey: 'huvela.safety.breadcrumbs.exposure_reviews' }],
  permission: 'huvela.safety.view',
});
</script>

<template>
  <ImansPage
    id="huvela-safety-exposure-reviews"
    width="full"
  >
    <SafetyRegister mode="reviews" />
  </ImansPage>
</template>

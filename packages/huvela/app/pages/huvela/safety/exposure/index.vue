<script setup lang="ts">
import { SafetyRegister } from '../../../../areas/safety';

definePageMeta({
  layout: 'shell',
  section: 'administration',
  breadcrumb: [{ labelKey: 'huvela.safety.nav.overview', to: '/huvela/safety' }, { labelKey: 'huvela.safety.nav.exposure' }],
  permission: 'huvela.safety.view',
});
</script>

<template>
  <ImansPage
    id="huvela-safety-exposure"
    width="full"
  >
    <SafetyRegister mode="groups" />
  </ImansPage>
</template>

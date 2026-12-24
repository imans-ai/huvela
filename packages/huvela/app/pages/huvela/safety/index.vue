<script setup lang="ts">
import { SafetyRegister } from '../../../areas/safety';

definePageMeta({
  layout: 'shell',
  section: 'administration',
  breadcrumb: [{ labelKey: 'huvela.safety.nav.overview' }],
  permission: 'huvela.safety.view',
});
</script>

<template>
  <ImansPage
    id="huvela-safety"
    width="full"
  >
    <SafetyRegister mode="overview" />
  </ImansPage>
</template>

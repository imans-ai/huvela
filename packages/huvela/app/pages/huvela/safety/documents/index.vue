<script setup lang="ts">
import { SafetyTechnicalRegister } from '../../../../areas/safety';

definePageMeta({
  layout: 'shell',
  section: 'administration',
  breadcrumb: [{ labelKey: 'huvela.safety.nav.overview', to: '/huvela/safety' }, { labelKey: 'huvela.safety.nav.documents' }],
  permission: 'huvela.safety.documents_manage',
});
</script>

<template>
  <ImansPage
    id="huvela-safety-documents"
    width="full"
  >
    <SafetyTechnicalRegister />
  </ImansPage>
</template>

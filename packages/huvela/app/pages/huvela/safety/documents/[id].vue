<script setup lang="ts">
import { SafetyTechnicalRegister } from '../../../../areas/safety';

definePageMeta({
  layout: 'shell',
  section: 'administration',
  breadcrumb: [{ labelKey: 'huvela.safety.nav.overview', to: '/huvela/safety' }, { labelKey: 'huvela.safety.nav.documents', to: '/huvela/safety/documents' }, { labelKey: 'huvela.safety.breadcrumbs.document' }],
  permission: 'huvela.safety.documents_manage',
});

const route = useRoute();
</script>

<template>
  <ImansPage
    id="huvela-safety-documents-id"
    width="full"
  >
    <SafetyTechnicalRegister :document-id="String(route.params.id)" />
  </ImansPage>
</template>

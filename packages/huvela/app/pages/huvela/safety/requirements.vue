<script setup lang="ts">
import { RequirementMatrix } from '../../../areas/safety';

definePageMeta({
  layout: 'shell',
  section: 'administration',
  breadcrumb: [{ labelKey: 'huvela.safety.nav.overview', to: '/huvela/safety' }, { labelKey: 'huvela.safety.nav.requirements' }],
  permission: 'huvela.safety.view',
});
</script>

<template>
  <ImansPage
    id="huvela-safety-requirements"
    width="full"
  >
    <RequirementMatrix />
  </ImansPage>
</template>

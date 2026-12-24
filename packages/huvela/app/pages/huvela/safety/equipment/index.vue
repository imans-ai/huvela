<script setup lang="ts">
import { PpeRegister } from '../../../../areas/safety';

definePageMeta({
  layout: 'shell',
  section: 'administration',
  breadcrumb: [{ labelKey: 'huvela.safety.nav.overview', to: '/huvela/safety' }, { labelKey: 'huvela.safety.nav.equipment' }],
  permission: 'huvela.safety.equipment_issue',
});
</script>

<template>
  <ImansPage
    id="huvela-safety-equipment"
    width="full"
  >
    <PpeRegister view="catalog" />
  </ImansPage>
</template>

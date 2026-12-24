<script setup lang="ts">
import { PpeRegister } from '../../../../areas/safety';

definePageMeta({
  layout: 'shell',
  section: 'administration',
  breadcrumb: [{ labelKey: 'huvela.safety.nav.overview', to: '/huvela/safety' }, { labelKey: 'huvela.safety.nav.equipment', to: '/huvela/safety/equipment' }, { labelKey: 'huvela.safety.breadcrumbs.pick_list' }],
  permission: 'huvela.safety.equipment_issue',
});
</script>

<template>
  <ImansPage
    id="huvela-safety-equipment-pick-list"
    width="full"
  >
    <PpeRegister view="pick" />
  </ImansPage>
</template>

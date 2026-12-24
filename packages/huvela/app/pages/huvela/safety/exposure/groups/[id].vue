<script setup lang="ts">
import { SafetyRegister } from '../../../../../areas/safety';

definePageMeta({
  layout: 'shell',
  section: 'administration',
  breadcrumb: [{ labelKey: 'huvela.safety.nav.overview', to: '/huvela/safety' }, { labelKey: 'huvela.safety.nav.exposure', to: '/huvela/safety/exposure' }, { labelKey: 'huvela.safety.breadcrumbs.exposure_group' }],
  permission: 'huvela.safety.view',
});

const route = useRoute();
</script>

<template>
  <ImansPage
    id="huvela-safety-exposure-groups-id"
    width="full"
  >
    <SafetyRegister
      mode="groups"
      :group-id="String(route.params.id)"
    />
  </ImansPage>
</template>

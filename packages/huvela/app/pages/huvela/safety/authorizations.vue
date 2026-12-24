<script setup lang="ts">
import { AuthorizationRegister } from '../../../areas/safety';

definePageMeta({
  layout: 'shell',
  section: 'administration',
  breadcrumb: [{ labelKey: 'huvela.safety.nav.overview', to: '/huvela/safety' }, { labelKey: 'huvela.safety.nav.authorizations' }],
  permission: 'huvela.safety.authorizations_manage',
});
</script>

<template>
  <ImansPage
    id="huvela-safety-authorizations"
    width="full"
  >
    <AuthorizationRegister />
  </ImansPage>
</template>

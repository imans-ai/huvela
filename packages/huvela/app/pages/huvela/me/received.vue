<script setup lang="ts">
import { IssuanceReceived } from '../../../areas/issuance';

definePageMeta({ layout: 'shell', breadcrumb: [{ labelKey: 'huvela.nav.sections.me', to: '/huvela/me' }, { labelKey: 'huvela.issuance.nav.my_received' }], permission: 'huvela.self.use' });
</script>

<template>
  <ImansPage
    id="huvela-me-received"
    width="medium"
  >
    <IssuanceReceived />
  </ImansPage>
</template>

<script setup lang="ts">
import { IssuanceCounter } from '../../../areas/issuance';

definePageMeta({ layout: 'shell', section: 'people', breadcrumb: [{ labelKey: 'huvela.issuance.nav.counter' }], permission: 'huvela.issuance.perform' });
</script>

<template>
  <ImansPage
    id="huvela-issuance"
    width="full"
  >
    <IssuanceCounter />
  </ImansPage>
</template>

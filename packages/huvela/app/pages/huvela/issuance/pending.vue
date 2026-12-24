<script setup lang="ts">
import { IssuancePending } from '../../../areas/issuance';

definePageMeta({ layout: 'shell', section: 'people', breadcrumb: [{ labelKey: 'huvela.issuance.nav.pending' }], permission: 'huvela.issuance.pending_view' });
</script>

<template>
  <ImansPage
    id="huvela-issuance-pending"
    width="full"
  >
    <IssuancePending />
  </ImansPage>
</template>

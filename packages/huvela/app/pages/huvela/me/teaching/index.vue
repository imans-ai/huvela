<script setup lang="ts">
import { SessionList } from '../../../../areas/learning';

definePageMeta({ layout: 'shell', section: 'me', permission: 'huvela.learning.teach', breadcrumb: [{ labelKey: 'huvela.learning.nav.my_teaching' }] });
</script>

<template>
  <ImansPage
    id="huvela-me-teaching"
    width="full"
  >
    <SessionList teaching />
  </ImansPage>
</template>

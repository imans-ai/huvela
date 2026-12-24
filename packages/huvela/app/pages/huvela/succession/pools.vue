<script setup lang="ts">
/**
 * Succession Pools and their memberships (`/huvela/succession/pools`).
 */
import { SuccessionDesk } from '../../../areas/succession';

definePageMeta({
  layout: 'shell',
  section: 'talent',
  breadcrumb: [{ labelKey: 'huvela.succession.nav.overview', to: '/huvela/succession' }, { labelKey: 'huvela.succession.nav.pools' }],
  permission: 'huvela.succession.read',
});
</script>

<template>
  <ImansPage
    id="huvela-succession-pools"
    width="full"
  >
    <SuccessionDesk view="pools" />
  </ImansPage>
</template>

<script setup lang="ts">
/**
 * Bench views by unit (`/huvela/succession`).
 */
import { SuccessionDesk } from '../../../areas/succession';

definePageMeta({
  layout: 'shell',
  section: 'talent',
  breadcrumb: [{ labelKey: 'huvela.succession.nav.overview' }],
  permission: 'huvela.succession.read',
});
</script>

<template>
  <ImansPage
    id="huvela-succession"
    width="full"
  >
    <SuccessionDesk view="overview" />
  </ImansPage>
</template>

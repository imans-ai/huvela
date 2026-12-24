<script setup lang="ts">
/**
 * Movement Batches and their previews (`/huvela/people/batches`): many relationships changed by one
 * decision, built from the people list's filters or a changes spreadsheet. The body is the batches
 * group's screen.
 */
import { BatchesScreen } from '../../../areas/people';

definePageMeta({
  layout: 'shell',
  section: 'people',
  breadcrumb: [{ labelKey: 'huvela.people.nav.batches' }],
  permission: 'huvela.movements.manage',
});
</script>

<template>
  <ImansPage
    id="huvela-people-batches"
    width="full"
  >
    <BatchesScreen />
  </ImansPage>
</template>

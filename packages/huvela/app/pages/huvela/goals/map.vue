<script setup lang="ts">
/**
 * The map of a cycle (`/huvela/goals/map`).
 */
import { AlignmentScreen } from '../../../areas/goals';

definePageMeta({
  layout: 'shell',
  section: 'talent',
  breadcrumb: [{ labelKey: 'huvela.goals.nav.goals', to: '/huvela/goals' }, { labelKey: 'huvela.goals.nav.map' }],
  permission: 'huvela.goals.use',
});
</script>

<template>
  <ImansPage
    id="huvela-goals-map"
    width="full"
  >
    <AlignmentScreen mode="map" />
  </ImansPage>
</template>

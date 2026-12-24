<script setup lang="ts">
/**
 * Company and unit goals of a cycle (`/huvela/goals`), grouped by owner, for the cycle in `?cycle=`
 * and, when chosen, one unit.
 */
import { CollectiveGoalsScreen } from '../../../areas/goals';

definePageMeta({
  layout: 'shell',
  section: 'talent',
  breadcrumb: [{ labelKey: 'huvela.goals.nav.goals' }],
  permission: 'huvela.goals.use',
});
</script>

<template>
  <ImansPage
    id="huvela-goals"
    width="full"
  >
    <CollectiveGoalsScreen />
  </ImansPage>
</template>

<script setup lang="ts">
/**
 * Goal cycles (`/huvela/goals/cycles`): every cycle with its phase today; a Goals Steward creates
 * one.
 */
import { CyclesScreen } from '../../../../areas/goals';

definePageMeta({
  layout: 'shell',
  section: 'talent',
  breadcrumb: [{ labelKey: 'huvela.goals.nav.goals', to: '/huvela/goals' }, { labelKey: 'huvela.goals.nav.cycles' }],
  permission: 'huvela.goals.manage',
});
</script>

<template>
  <ImansPage
    id="huvela-goals-cycles"
    width="full"
  >
    <CyclesScreen />
  </ImansPage>
</template>

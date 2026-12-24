<script setup lang="ts">
import { RitualScreen } from '../../../../areas/goals';

definePageMeta({
  layout: 'shell',
  section: 'talent',
  breadcrumb: [{ labelKey: 'huvela.goals.nav.goals', to: '/huvela/goals' }, { labelKey: 'huvela.goals_rituals.title' }],
  permission: 'huvela.goals.use',
});
</script>

<template>
  <ImansPage
    id="huvela-goals-rituals"
    width="full"
  >
    <RitualScreen />
  </ImansPage>
</template>

<script setup lang="ts">
import { RitualScreen } from '../../../../areas/goals';

definePageMeta({
  layout: 'shell',
  section: 'talent',
  breadcrumb: [{ labelKey: 'huvela.goals.nav.goals', to: '/huvela/goals' }, { labelKey: 'huvela.goals_rituals.title', to: '/huvela/goals/rituals' }, { labelKey: 'huvela.goals_rituals.meeting' }],
  permission: 'huvela.goals.use',
});

const route = useRoute();
</script>

<template>
  <ImansPage
    id="huvela-goals-rituals-id"
    width="full"
  >
    <RitualScreen :id="String(route.params.id)" />
  </ImansPage>
</template>

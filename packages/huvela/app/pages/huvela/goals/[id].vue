<script setup lang="ts">
/**
 * One goal, the shared detail (`/huvela/goals/[id]`). The tree is its own page
 * (`/huvela/goals/tree`).
 */
import { computed } from 'vue';
import { GoalScreen } from '../../../areas/goals';

definePageMeta({
  layout: 'shell',
  section: 'talent',
  breadcrumb: [{ labelKey: 'huvela.goals.nav.goals', to: '/huvela/goals' }, { labelKey: 'huvela.goals.breadcrumbs.goal' }],
  permission: 'huvela.goals.use',
});

const route = useRoute();
const goalId = computed(() => String(route.params.id));
</script>

<template>
  <ImansPage
    id="huvela-goals-id"
    width="medium"
  >
    <GoalScreen :goal-id="goalId" />
  </ImansPage>
</template>

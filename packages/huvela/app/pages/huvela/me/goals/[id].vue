<script setup lang="ts">
/**
 * One goal, the shared detail (`/huvela/me/goals/[id]`).
 */
import { computed } from 'vue';
import { GoalScreen } from '../../../../areas/goals';

definePageMeta({
  layout: 'shell',
  breadcrumb: [{ labelKey: 'huvela.nav.sections.me', to: '/huvela/me' }, { labelKey: 'huvela.goals.nav.my_goals', to: '/huvela/me/goals' }, { labelKey: 'huvela.goals.breadcrumbs.goal' }],
  permission: 'huvela.goals.use',
});

const route = useRoute();
const goalId = computed(() => String(route.params.id));
</script>

<template>
  <ImansPage
    id="huvela-me-goals-id"
    width="medium"
  >
    <GoalScreen :goal-id="goalId" />
  </ImansPage>
</template>

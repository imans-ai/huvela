<script setup lang="ts">
/**
 * One Goal Cycle (`/huvela/goals/cycles/[id]`): the phase line against its dates, its scope and
 * settings. The programme statistics and the closing come from the `programme` and `closing` groups.
 */
import { computed } from 'vue';
import { CycleScreen } from '../../../../areas/goals';

definePageMeta({
  layout: 'shell',
  section: 'talent',
  breadcrumb: [{ labelKey: 'huvela.goals.nav.goals', to: '/huvela/goals' }, { labelKey: 'huvela.goals.nav.cycles', to: '/huvela/goals/cycles' }, { labelKey: 'huvela.goals.breadcrumbs.cycle' }],
  permission: 'huvela.goals.manage',
});

const route = useRoute();
const cycleId = computed(() => String(route.params.id));
</script>

<template>
  <ImansPage
    id="huvela-goals-cycles-id"
    width="full"
  >
    <CycleScreen :id="cycleId" />
  </ImansPage>
</template>

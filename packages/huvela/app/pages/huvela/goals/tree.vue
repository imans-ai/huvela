<script setup lang="ts">
/**
 * The tree from the Organization goals of a cycle (`/huvela/goals/tree`).
 */
import { AlignmentScreen } from '../../../areas/goals';

definePageMeta({
  layout: 'shell',
  section: 'talent',
  breadcrumb: [{ labelKey: 'huvela.goals.nav.goals', to: '/huvela/goals' }, { labelKey: 'huvela.goals.nav.tree' }],
  permission: 'huvela.goals.use',
});
</script>

<template>
  <ImansPage
    id="huvela-goals-tree"
    width="full"
  >
    <AlignmentScreen mode="tree" />
  </ImansPage>
</template>

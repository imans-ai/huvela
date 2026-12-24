<script setup lang="ts">
/**
 * My goals (`/huvela/me/goals`): my goals by cycle, the collective goals I am Accountable for, the
 * goals I take part in, and a new draft.
 */
import { MyGoalsScreen } from '../../../../areas/goals';

definePageMeta({
  layout: 'shell',
  breadcrumb: [{ labelKey: 'huvela.nav.sections.me', to: '/huvela/me' }, { labelKey: 'huvela.goals.nav.my_goals' }],
  permission: 'huvela.goals.use',
});
</script>

<template>
  <ImansPage
    id="huvela-me-goals"
    width="medium"
  >
    <MyGoalsScreen />
  </ImansPage>
</template>

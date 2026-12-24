<script setup lang="ts">
/**
 * Every roster the viewer plans (`/huvela/time/rosters`): a planner keeps Rosters for an
 * Establishment and its Crews on a week grid and publishes them as Roster Versions. A time
 * specialist plans the rows a Grant covers.
 */
import { RosterPlanner, localDate } from '../../../areas/worktime';

definePageMeta({
  layout: 'shell',
  section: 'administration',
  breadcrumb: [{ labelKey: 'huvela.worktime.nav.time_tracking', to: '/huvela/time' }, { labelKey: 'huvela.worktime.breadcrumbs.rosters' }],
  permission: 'huvela.rosters.plan',
});

const today = localDate();
</script>

<template>
  <ImansPage
    id="huvela-time-rosters"
    width="full"
  >
    <RosterPlanner :today="today" />
  </ImansPage>
</template>

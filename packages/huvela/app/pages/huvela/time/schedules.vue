<script setup lang="ts">
/**
 * Time tracking › Schedules (`/huvela/time/schedules`): the Organization's Work Schedules, Shift
 * Templates and Crews. A person's Arrangement points at a schedule version and changes only by a
 * Movement.
 */
import { SchedulesSettings } from '../../../areas/worktime';

definePageMeta({
  layout: 'shell',
  section: 'administration',
  breadcrumb: [{ labelKey: 'huvela.worktime.nav.time_tracking', to: '/huvela/time' }, { labelKey: 'huvela.worktime.breadcrumbs.schedules' }],
  permission: 'huvela.time.configure',
});
</script>

<template>
  <ImansPage
    id="huvela-time-schedules"
    width="full"
  >
    <SchedulesSettings />
  </ImansPage>
</template>

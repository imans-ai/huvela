<script setup lang="ts">
/**
 * The board (`/huvela/journeys`): running Journeys by kind and Phase, overdue Tasks by Journey
 * Role, and the worklists HR acts on.
 */
import { JourneyBoard } from '../../../areas/journeys';
import { JourneyReleaseLinks } from '../../../areas/climate';
import { useAccess } from '../../../kernel/access';

definePageMeta({
  layout: 'shell',
  section: 'people',
  breadcrumb: [{ labelKey: 'huvela.journeys.nav.board' }],
  permission: 'huvela.journeys.view',
});

const { mayUse } = useAccess();
</script>

<template>
  <ImansPage
    id="huvela-journeys"
    width="full"
  >
    <JourneyBoard />
    <JourneyReleaseLinks v-if="mayUse('huvela.climate.view') && mayUse('huvela.climate_results.read')" />
  </ImansPage>
</template>

<script setup lang="ts">
/**
 * One Survey Round: setup and progress (`/huvela/climate/rounds/[id]`).
 */
import { RoundScreen } from '../../../../../areas/climate';

definePageMeta({
  layout: 'shell',
  section: 'talent',
  breadcrumb: [{ labelKey: 'huvela.climate.nav.surveys', to: '/huvela/climate/surveys' }, { labelKey: 'huvela.climate.breadcrumbs.round' }],
  permission: 'huvela.climate.view',
});

const route = useRoute();
const roundId = computed(() => String(route.params.id));
</script>

<template>
  <ImansPage
    id="huvela-climate-round"
    width="medium"
  >
    <RoundScreen :round-id="roundId" />
  </ImansPage>
</template>

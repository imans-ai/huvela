<script setup lang="ts">
/**
 * Life Events to confirm (`/huvela/compensation/benefits/life-events`).
 */
import { ChoiceWorkspace } from '../../../../areas/compensation';

definePageMeta({
  layout: 'shell',
  section: 'compensation',
  breadcrumb: [{ labelKey: 'huvela.compensation.nav.overview', to: '/huvela/compensation' }, { labelKey: 'huvela.compensation.nav.life_events' }],
  permission: 'huvela.benefit_choices.manage',
});
</script>

<template>
  <ImansPage
    id="huvela-compensation-life-events"
    width="full"
  >
    <ChoiceWorkspace section="life_events" />
  </ImansPage>
</template>

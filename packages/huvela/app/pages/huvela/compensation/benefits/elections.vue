<script setup lang="ts">
/**
 * The hand-over queue of Benefit Elections (`/huvela/compensation/benefits/elections`).
 */
import { ChoiceWorkspace } from '../../../../areas/compensation';

definePageMeta({
  layout: 'shell',
  section: 'compensation',
  breadcrumb: [{ labelKey: 'huvela.compensation.nav.overview', to: '/huvela/compensation' }, { labelKey: 'huvela.compensation.nav.elections' }],
  permission: 'huvela.benefit_choices.manage',
});
</script>

<template>
  <ImansPage
    id="huvela-compensation-elections"
    width="full"
  >
    <ChoiceWorkspace section="elections" />
  </ImansPage>
</template>

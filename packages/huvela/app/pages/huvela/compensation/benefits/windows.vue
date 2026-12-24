<script setup lang="ts">
/**
 * Choice Windows (`/huvela/compensation/benefits/windows`).
 */
import { ChoiceWorkspace } from '../../../../areas/compensation';

definePageMeta({
  layout: 'shell',
  section: 'compensation',
  breadcrumb: [{ labelKey: 'huvela.compensation.nav.overview', to: '/huvela/compensation' }, { labelKey: 'huvela.compensation.nav.choice_windows' }],
  permission: 'huvela.benefit_choices.manage',
});
</script>

<template>
  <ImansPage
    id="huvela-compensation-choice-windows"
    width="full"
  >
    <ChoiceWorkspace section="windows" />
  </ImansPage>
</template>

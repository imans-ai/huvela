<script setup lang="ts">
/**
 * Flexible Benefit Programs (`/huvela/compensation/benefits`).
 */
import { ChoiceWorkspace } from '../../../../areas/compensation';

definePageMeta({
  layout: 'shell',
  section: 'compensation',
  breadcrumb: [{ labelKey: 'huvela.compensation.nav.overview', to: '/huvela/compensation' }, { labelKey: 'huvela.compensation.nav.benefit_programs' }],
  permission: 'huvela.benefit_choices.manage',
});
</script>

<template>
  <ImansPage
    id="huvela-compensation-benefit-programs"
    width="full"
  >
    <ChoiceWorkspace section="programs" />
  </ImansPage>
</template>

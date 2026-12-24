<script setup lang="ts">
/**
 * One program and its versions (`/huvela/compensation/benefits/[programId]`).
 */
import { ChoiceWorkspace } from '../../../../areas/compensation';

definePageMeta({
  layout: 'shell',
  section: 'compensation',
  breadcrumb: [{ labelKey: 'huvela.compensation.nav.overview', to: '/huvela/compensation' }, { labelKey: 'huvela.compensation.nav.benefit_programs', to: '/huvela/compensation/benefits' }, { labelKey: 'huvela.compensation.breadcrumbs.program' }],
  permission: 'huvela.benefit_choices.manage',
});

const route = useRoute();
</script>

<template>
  <ImansPage
    id="huvela-compensation-benefit-program"
    width="full"
  >
    <ChoiceWorkspace
      section="programs"
      :program-id="String(route.params.programId)"
    />
  </ImansPage>
</template>

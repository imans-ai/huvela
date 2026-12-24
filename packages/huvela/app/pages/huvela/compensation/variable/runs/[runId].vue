<script setup lang="ts">
import { VariableWorkspace } from '../../../../../areas/compensation';
/**
 * One Award Run and its delivery (`/huvela/compensation/variable/runs/[runId]`).
 */
definePageMeta({
  layout: 'shell',
  section: 'compensation',
  breadcrumb: [{ labelKey: 'huvela.compensation.nav.overview', to: '/huvela/compensation' }, { labelKey: 'huvela.compensation.nav.variable', to: '/huvela/compensation/variable' }, { labelKey: 'huvela.compensation.breadcrumbs.award_run' }],
  permission: 'huvela.variable_pay.manage',
});
</script>

<template>
  <ImansPage
    id="huvela-compensation-award-run"
    width="full"
  >
    <VariableWorkspace mode="run" />
  </ImansPage>
</template>

<script setup lang="ts">
import { VariableWorkspace } from '../../../../../../areas/compensation';
/**
 * One Plan Version and its results (`/huvela/compensation/variable/[planId]/versions/[v]`).
 */
definePageMeta({
  layout: 'shell',
  section: 'compensation',
  breadcrumb: [{ labelKey: 'huvela.compensation.nav.overview', to: '/huvela/compensation' }, { labelKey: 'huvela.compensation.nav.variable', to: '/huvela/compensation/variable' }, { labelKey: 'huvela.compensation.breadcrumbs.plan_version' }],
  permission: 'huvela.variable_pay.manage',
});
</script>

<template>
  <ImansPage
    id="huvela-compensation-variable-plan-version"
    width="full"
  >
    <VariableWorkspace mode="version" />
  </ImansPage>
</template>

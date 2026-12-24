<script setup lang="ts">
import { VariableWorkspace } from '../../../../../areas/compensation';
/**
 * One plan: versions, instruments, classification (`/huvela/compensation/variable/[planId]`).
 */
definePageMeta({
  layout: 'shell',
  section: 'compensation',
  breadcrumb: [{ labelKey: 'huvela.compensation.nav.overview', to: '/huvela/compensation' }, { labelKey: 'huvela.compensation.nav.variable', to: '/huvela/compensation/variable' }, { labelKey: 'huvela.compensation.breadcrumbs.plan' }],
  permission: 'huvela.variable_pay.manage',
});
</script>

<template>
  <ImansPage
    id="huvela-compensation-variable-plan"
    width="full"
  >
    <VariableWorkspace mode="plan" />
  </ImansPage>
</template>

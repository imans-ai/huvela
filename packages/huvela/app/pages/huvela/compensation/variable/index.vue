<script setup lang="ts">
import { VariableWorkspace } from '../../../../areas/compensation';
/**
 * Variable Pay Plans (`/huvela/compensation/variable`).
 */
definePageMeta({
  layout: 'shell',
  section: 'compensation',
  breadcrumb: [{ labelKey: 'huvela.compensation.nav.overview', to: '/huvela/compensation' }, { labelKey: 'huvela.compensation.nav.variable' }],
  permission: 'huvela.variable_pay.manage',
});
</script>

<template>
  <ImansPage
    id="huvela-compensation-variable"
    width="full"
  >
    <VariableWorkspace mode="plans" />
  </ImansPage>
</template>

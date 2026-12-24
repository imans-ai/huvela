<script setup lang="ts">
/**
 * The run board (`/huvela/payroll`): runs by Legal Entity and period with their state, findings,
 * publication and payment facts, deadlines and next step.
 */
import { RunBoard } from '../../../areas/payroll';

definePageMeta({
  layout: 'shell',
  section: 'administration',
  breadcrumb: [{ labelKey: 'huvela.nav.sections.administration' }, { labelKey: 'huvela.payroll.nav.runs' }],
  permission: 'huvela.payroll.view',
});
</script>

<template>
  <ImansPage
    id="huvela-payroll"
    width="full"
  >
    <RunBoard />
  </ImansPage>
</template>

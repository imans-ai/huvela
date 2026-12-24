<script setup lang="ts">
/**
 * One run (`/huvela/payroll/runs/[id]`): inputs, findings, package and dispatch, result, statements.
 */
import { RunPage } from '../../../../../areas/payroll';

definePageMeta({
  layout: 'shell',
  section: 'administration',
  breadcrumb: [{ labelKey: 'huvela.nav.sections.administration' }, { labelKey: 'huvela.payroll.nav.runs', to: '/huvela/payroll' }, { labelKey: 'huvela.payroll.nav.run' }],
  permission: 'huvela.payroll.view',
});

const route = useRoute();
</script>

<template>
  <ImansPage
    id="huvela-payroll-run"
    width="full"
  >
    <RunPage
      :run-id="String(route.params.id)"
    />
  </ImansPage>
</template>

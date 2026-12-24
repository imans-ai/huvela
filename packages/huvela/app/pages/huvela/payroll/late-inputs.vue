<script setup lang="ts">
import { LateInputsList } from '../../../areas/payroll';

definePageMeta({
  layout: 'shell',
  section: 'administration',
  breadcrumb: [{ labelKey: 'huvela.nav.sections.administration' }, { labelKey: 'huvela.payroll.nav.late_inputs' }],
  permission: 'huvela.payroll.view',
});
</script>

<template>
  <ImansPage
    id="huvela-payroll-late-inputs"
    width="full"
  >
    <LateInputsList />
  </ImansPage>
</template>

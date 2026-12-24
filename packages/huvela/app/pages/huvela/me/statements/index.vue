<script setup lang="ts">
/**
 * For me › My statements (`/huvela/me/statements`): the Person's own published Pay Statements by
 * year, under the self rule only.
 */
import { MyStatementsList } from '../../../../areas/payroll';

definePageMeta({
  layout: 'shell',
  breadcrumb: [{ labelKey: 'huvela.nav.sections.me', to: '/huvela/me' }, { labelKey: 'huvela.payroll.nav.my_statements' }],
  permission: 'huvela.self.use',
});
</script>

<template>
  <ImansPage
    id="huvela-me-statements"
    width="medium"
  >
    <MyStatementsList />
  </ImansPage>
</template>

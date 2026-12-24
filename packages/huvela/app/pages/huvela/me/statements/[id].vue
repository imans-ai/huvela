<script setup lang="ts">
/**
 * One of my Pay Statements (`/huvela/me/statements/[id]`): the processor's document through a
 * logged Read Link, and my questions about it.
 */
import { StatementViewer } from '../../../../areas/payroll';

definePageMeta({
  layout: 'shell',
  breadcrumb: [{ labelKey: 'huvela.nav.sections.me', to: '/huvela/me' }, { labelKey: 'huvela.payroll.nav.my_statements', to: '/huvela/me/statements' }, { labelKey: 'huvela.payroll.nav.my_statement' }],
  permission: 'huvela.self.use',
});

const route = useRoute();
</script>

<template>
  <ImansPage
    id="huvela-me-statement"
    width="medium"
  >
    <StatementViewer :statement-id="String(route.params.id)" />
  </ImansPage>
</template>

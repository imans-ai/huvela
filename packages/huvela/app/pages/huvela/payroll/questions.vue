<script setup lang="ts">
/**
 * Statement Questions (`/huvela/payroll/questions`): what people asked about their statements, for
 * payroll to answer.
 */
import { QuestionsList } from '../../../areas/payroll';

definePageMeta({
  layout: 'shell',
  section: 'administration',
  breadcrumb: [{ labelKey: 'huvela.nav.sections.administration' }, { labelKey: 'huvela.payroll.nav.questions' }],
  permission: 'huvela.payroll.prepare',
});
</script>

<template>
  <ImansPage
    id="huvela-payroll-questions"
    width="medium"
  >
    <QuestionsList />
  </ImansPage>
</template>

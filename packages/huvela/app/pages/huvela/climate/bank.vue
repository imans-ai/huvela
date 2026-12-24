<script setup lang="ts">
import { QuestionBank } from '../../../areas/climate';

definePageMeta({
  layout: 'shell',
  section: 'talent',
  breadcrumb: [{ labelKey: 'huvela.climate.nav.bank' }],
  permission: 'huvela.climate.manage',
});
</script>

<template>
  <ImansPage
    id="huvela-climate-bank"
    width="full"
  >
    <QuestionBank />
  </ImansPage>
</template>

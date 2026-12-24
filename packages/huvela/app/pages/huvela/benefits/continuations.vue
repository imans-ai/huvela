<script setup lang="ts">
import { ContinuationWorklist } from '../../../areas/benefits';

definePageMeta({
  layout: 'shell',
  section: 'compensation',
  breadcrumb: [{ labelKey: 'huvela.benefits.nav.overview', to: '/huvela/benefits' }, { labelKey: 'huvela.benefits.nav.continuations' }],
  permission: 'huvela.benefits.view',
});
</script>

<template>
  <ImansPage
    id="huvela-benefits-continuations"
    width="full"
  >
    <ContinuationWorklist />
  </ImansPage>
</template>

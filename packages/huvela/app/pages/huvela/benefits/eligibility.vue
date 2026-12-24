<script setup lang="ts">
import { BenefitOperations } from '../../../areas/benefits';

definePageMeta({
  layout: 'shell',
  section: 'compensation',
  breadcrumb: [{ labelKey: 'huvela.benefits.nav.overview', to: '/huvela/benefits' }, { labelKey: 'huvela.benefits.nav.eligibility' }],
  permission: 'huvela.benefits.view',
});
</script>

<template>
  <ImansPage
    id="huvela-benefits-eligibility"
    width="full"
  >
    <BenefitOperations group="eligibility" />
  </ImansPage>
</template>

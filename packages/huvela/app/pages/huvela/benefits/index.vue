<script setup lang="ts">
import { LapseReviews } from '../../../areas/benefits';

definePageMeta({
  layout: 'shell',
  section: 'compensation',
  breadcrumb: [{ labelKey: 'huvela.benefits.nav.overview' }],
  permission: 'huvela.benefits.view',
});
</script>

<template>
  <ImansPage
    id="huvela-benefits"
    width="full"
  >
    <LapseReviews />
  </ImansPage>
</template>

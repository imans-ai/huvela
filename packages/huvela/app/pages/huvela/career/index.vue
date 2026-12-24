<script setup lang="ts">
import { CareerCatalogue } from '../../../areas/career';

definePageMeta({
  layout: 'shell',
  section: 'talent',
  breadcrumb: [{ labelKey: 'huvela.career.nav.overview' }],
  permission: 'huvela.career.view',
});
</script>

<template>
  <ImansPage
    id="huvela-career"
    width="full"
  >
    <CareerCatalogue />
  </ImansPage>
</template>

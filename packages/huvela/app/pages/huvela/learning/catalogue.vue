<script setup lang="ts">
import { CatalogueList } from '../../../areas/learning';

definePageMeta({
  layout: 'shell',
  section: 'talent',
  breadcrumb: [{ labelKey: 'huvela.learning.nav.overview', to: '/huvela/learning' }, { labelKey: 'huvela.learning.nav.catalogue' }],
  permission: 'huvela.learning.view',
});
</script>

<template>
  <ImansPage
    id="huvela-learning-catalogue"
    width="full"
  >
    <CatalogueList />
  </ImansPage>
</template>

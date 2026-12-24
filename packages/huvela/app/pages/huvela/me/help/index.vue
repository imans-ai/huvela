<script setup lang="ts">
import { ArticleLinks } from '../../../../areas/services';

definePageMeta({
  layout: 'shell',
  breadcrumb: [{ labelKey: 'huvela.services.nav.my_services', to: '/huvela/me/services' }, { labelKey: 'huvela.services.knowledge.title' }],
  permission: 'huvela.self.use',
});
</script>

<template>
  <ImansPage
    id="huvela-me-help"
    width="medium"
  >
    <ArticleLinks />
  </ImansPage>
</template>

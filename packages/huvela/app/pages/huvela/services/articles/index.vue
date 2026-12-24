<script setup lang="ts">
import { ArticleManagement } from '../../../../areas/services';

definePageMeta({
  layout: 'shell',
  section: 'talent',
  breadcrumb: [{ labelKey: 'huvela.services.nav.desk', to: '/huvela/services' }, { labelKey: 'huvela.services.breadcrumbs.articles' }],
  permission: 'huvela.self.use',
});
</script>

<template>
  <ImansPage
    id="huvela-services-articles"
    width="medium"
  >
    <ArticleManagement />
  </ImansPage>
</template>

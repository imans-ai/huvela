<script setup lang="ts">
import { ArticleEditor } from '../../../../areas/services';

definePageMeta({
  layout: 'shell',
  section: 'talent',
  breadcrumb: [{ labelKey: 'huvela.services.breadcrumbs.articles', to: '/huvela/services/articles' }, { labelKey: 'huvela.services.knowledge.new' }],
  permission: 'huvela.self.use',
});
</script>

<template>
  <ImansPage
    id="huvela-services-article-new"
    width="medium"
  >
    <ArticleEditor @saved="(key) => navigateTo(`/huvela/services/articles/${key}`)" />
  </ImansPage>
</template>

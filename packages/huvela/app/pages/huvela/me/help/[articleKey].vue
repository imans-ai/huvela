<script setup lang="ts">
import { ArticleReader } from '../../../../areas/services';

definePageMeta({
  layout: 'shell',
  breadcrumb: [{ labelKey: 'huvela.services.knowledge.title', to: '/huvela/me/help' }, { labelKey: 'huvela.services.knowledge.article' }],
  permission: 'huvela.self.use',
});

const route = useRoute();
const key = computed(() => String(route.params.articleKey ?? ''));
</script>

<template>
  <ImansPage
    id="huvela-me-help-articleKey"
    width="medium"
  >
    <ArticleReader
      :key="key"
      :article-key="key"
    />
  </ImansPage>
</template>

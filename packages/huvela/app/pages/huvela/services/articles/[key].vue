<script setup lang="ts">
import { ArticleEditor, useManageArticles } from '../../../../areas/services';
import { HuvelaRegion } from '../../../../kernel/screens';

definePageMeta({
  layout: 'shell',
  section: 'talent',
  breadcrumb: [{ labelKey: 'huvela.services.breadcrumbs.articles', to: '/huvela/services/articles' }, { labelKey: 'huvela.services.knowledge.editor' }],
  permission: 'huvela.self.use',
});

const route = useRoute();
const { t } = useI18n();
const key = computed(() => String(route.params.key ?? ''));
const initialLocale = computed(() => typeof route.query.locale === 'string' ? route.query.locale : undefined);
const articles = useManageArticles(() => ({ key: key.value }));
</script>

<template>
  <ImansPage
    id="huvela-services-article-key"
    width="medium"
  >
    <HuvelaRegion
      :query="articles"
      :not-found="{ title: t('huvela.services.knowledge.unavailable') }"
    >
      <template #default="{ data }">
        <ArticleEditor
          v-if="data[0]"
          :key="key"
          :article="data[0]"
          :initial-locale="initialLocale"
          @saved="articles.refresh()"
        />
      </template>
    </HuvelaRegion>
  </ImansPage>
</template>

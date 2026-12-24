<script setup lang="ts">
import { LibraryBrowser } from '../../../areas/intranet';

definePageMeta({
  layout: 'shell',
  breadcrumb: [{ labelKey: 'huvela.intranet.nav.intranet', to: '/huvela/feed' }, { labelKey: 'huvela.intranet.breadcrumbs.library' }],
  permission: 'huvela.intranet.view',
});
const { t } = useI18n();
</script>

<template>
  <ImansPage
    id="huvela-library"
    width="medium"
  >
    <template #intro>
      <ImansPageIntro
        icon="i-lucide-library"
        :title="t('huvela.intranet.breadcrumbs.library')"
        description=""
      />
    </template>
    <LibraryBrowser />
  </ImansPage>
</template>

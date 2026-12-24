<script setup lang="ts">
import { LibraryManager } from '../../../areas/intranet';

definePageMeta({
  layout: 'shell',
  section: 'talent',
  breadcrumb: [{ labelKey: 'huvela.intranet.nav.library' }],
  permission: 'huvela.intranet.library_manage',
});
const { t } = useI18n();
</script>

<template>
  <ImansPage
    id="huvela-intranet-library"
    width="full"
  >
    <template #intro>
      <ImansPageIntro
        icon="i-lucide-library"
        :title="t('huvela.intranet.nav.library')"
        description=""
      />
    </template>
    <LibraryManager />
  </ImansPage>
</template>

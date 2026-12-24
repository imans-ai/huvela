<script setup lang="ts">
import { CareersList } from '../../../areas/recruiting';

definePageMeta({
  layout: 'shell',
  section: 'talent',
  breadcrumb: [{ labelKey: 'huvela.recruiting.nav.worklist', to: '/huvela/recruiting' }, { labelKey: 'huvela.recruiting.breadcrumbs.careers_preview' }],
  permission: 'huvela.recruiting.view',
});

const { t } = useI18n();
</script>

<template>
  <ImansPage
    id="huvela-recruiting-careers-preview"
    width="full"
  >
    <template #intro>
      <ImansPageIntro
        icon="i-lucide-user-search"
        :title="t('huvela.recruiting.breadcrumbs.careers_preview')"
        description=""
      />
    </template>
    <CareersList preview />
  </ImansPage>
</template>

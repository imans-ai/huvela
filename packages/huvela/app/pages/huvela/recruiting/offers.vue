<script setup lang="ts">
import { OffersWorklist } from '../../../areas/recruiting';

definePageMeta({
  layout: 'shell',
  section: 'talent',
  breadcrumb: [{ labelKey: 'huvela.recruiting.nav.worklist', to: '/huvela/recruiting' }, { labelKey: 'huvela.recruiting.nav.offers' }],
  permission: 'huvela.recruiting.offers_manage',
});

const { t } = useI18n();
</script>

<template>
  <ImansPage
    id="huvela-recruiting-offers"
    width="full"
  >
    <template #intro>
      <ImansPageIntro
        icon="i-lucide-file-signature"
        :title="t('huvela.recruiting.nav.offers')"
        description=""
      />
    </template>
    <OffersWorklist />
  </ImansPage>
</template>

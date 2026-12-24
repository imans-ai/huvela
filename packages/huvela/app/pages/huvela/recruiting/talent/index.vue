<script setup lang="ts">
import { TalentSearch } from '../../../../areas/recruiting';

definePageMeta({
  layout: 'shell',
  section: 'talent',
  breadcrumb: [{ labelKey: 'huvela.recruiting.nav.worklist', to: '/huvela/recruiting' }, { labelKey: 'huvela.recruiting.nav.talent' }],
  permission: 'huvela.recruiting.talent_search',
});

const { t } = useI18n();
</script>

<template>
  <ImansPage
    id="huvela-recruiting-talent"
    width="full"
  >
    <template #intro>
      <ImansPageIntro
        icon="i-lucide-users"
        :title="t('huvela.recruiting.nav.talent')"
        description=""
      />
    </template>
    <TalentSearch />
  </ImansPage>
</template>

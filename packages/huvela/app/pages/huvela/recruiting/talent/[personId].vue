<script setup lang="ts">
import { PoolProfile } from '../../../../areas/recruiting';

definePageMeta({
  layout: 'shell',
  section: 'talent',
  breadcrumb: [{ labelKey: 'huvela.recruiting.nav.worklist', to: '/huvela/recruiting' }, { labelKey: 'huvela.recruiting.nav.talent', to: '/huvela/recruiting/talent' }, { labelKey: 'huvela.recruiting.breadcrumbs.talent_profile' }],
  permission: 'huvela.recruiting.talent_search',
});

const { t } = useI18n();
const route = useRoute();
</script>

<template>
  <ImansPage
    id="huvela-recruiting-talent-personId"
    width="full"
  >
    <template #intro>
      <ImansPageIntro
        icon="i-lucide-user-search"
        :title="t('huvela.recruiting.talent.section.title')"
        description=""
      />
    </template>
    <PoolProfile :person-id="String(route.params.personId)" />
  </ImansPage>
</template>

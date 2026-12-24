<script setup lang="ts">
/**
 * Hiring Cases (`/huvela/journeys/hiring`): HR's list, the soonest first day first, with each
 * case's state, its sections and whether the person is Cleared to Start. A case opens from the
 * new-person page, from an accepted offer, or from a draft.
 */
import { HiringCaseList } from '../../../../areas/journeys';

definePageMeta({
  layout: 'shell',
  section: 'people',
  breadcrumb: [{ labelKey: 'huvela.journeys.nav.board', to: '/huvela/journeys' }, { labelKey: 'huvela.journeys.nav.hiring' }],
  permission: 'huvela.hiring.view',
});

const { t } = useI18n();
</script>

<template>
  <ImansPage
    id="huvela-journeys-hiring"
    width="medium"
  >
    <div class="flex flex-col gap-4">
      <ImansPageIntro
        icon="i-lucide-user-plus"
        :title="t('huvela.journeys.hiring.list.page_title')"
        :description="t('huvela.journeys.hiring.list.page_description')"
      />
      <HiringCaseList />
    </div>
  </ImansPage>
</template>

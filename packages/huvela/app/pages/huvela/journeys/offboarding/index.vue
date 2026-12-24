<script setup lang="ts">
/**
 * Offboarding Cases (`/huvela/journeys/offboarding`): HR's list, the soonest last day first. A
 * worker's resignation or a manager's request arrives here; an undisclosed case is listed only to
 * the members of its Need-to-know List.
 */
import { OffboardingCaseList } from '../../../../areas/journeys';

definePageMeta({
  layout: 'shell',
  section: 'people',
  breadcrumb: [{ labelKey: 'huvela.journeys.nav.board', to: '/huvela/journeys' }, { labelKey: 'huvela.journeys.nav.offboarding' }],
  permission: 'huvela.offboarding.view',
});

const { t } = useI18n();
</script>

<template>
  <ImansPage
    id="huvela-journeys-offboarding"
    width="medium"
  >
    <div class="flex flex-col gap-4">
      <ImansPageIntro
        icon="i-lucide-log-out"
        :title="t('huvela.journeys.offboarding.list.page_title')"
        :description="t('huvela.journeys.offboarding.list.page_description')"
      />
      <OffboardingCaseList />
    </div>
  </ImansPage>
</template>

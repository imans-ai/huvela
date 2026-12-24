<script setup lang="ts">
/**
 * My hiring (`/huvela/me/hiring`; ADR 0081), phone first: the hire's own case, from the participant
 * facade, under `huvela.hiring.participate`, the one capability a pre-hire's Actor Stage opens.
 * Sections to fill or correct, documents to send from the camera, documents to sign, and what still
 * stands before the first day.
 */
import { MyHiring } from '../../../areas/journeys';

definePageMeta({
  layout: 'shell',
  breadcrumb: [{ labelKey: 'huvela.nav.sections.me', to: '/huvela/me' }, { labelKey: 'huvela.journeys.nav.my_hiring' }],
  permission: 'huvela.hiring.participate',
});

const { t } = useI18n();
</script>

<template>
  <ImansPage
    id="huvela-me-hiring"
    width="medium"
  >
    <div class="flex flex-col gap-4">
      <ImansPageIntro
        icon="i-lucide-user-round-check"
        :title="t('huvela.journeys.hiring.mine.page_title')"
        :description="t('huvela.journeys.hiring.mine.page_description')"
      />
      <MyHiring />
    </div>
  </ImansPage>
</template>

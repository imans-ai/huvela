<script setup lang="ts">
/**
 * Trial Reviews (`/huvela/journeys/trial-reviews`; the board's "Trial Reviews due" worklist): HR's
 * list of the reviews opened before each trial term ends, with the day a decision is due and the
 * manager's recommendation. HR decides in the Approval Case.
 */
import { TrialReviewList } from '../../../areas/journeys';

definePageMeta({
  layout: 'shell',
  section: 'people',
  breadcrumb: [{ labelKey: 'huvela.journeys.nav.board', to: '/huvela/journeys' }, { labelKey: 'huvela.journeys.onboarding.nav.trial_reviews' }],
  permission: 'huvela.journeys.view',
});

const { t } = useI18n();
</script>

<template>
  <ImansPage
    id="huvela-journeys-trial-reviews"
    width="medium"
  >
    <div class="flex flex-col gap-4">
      <ImansPageIntro
        icon="i-lucide-gavel"
        :title="t('huvela.journeys.onboarding.trial.page_title')"
        :description="t('huvela.journeys.onboarding.trial.page_description')"
      />
      <TrialReviewList />
    </div>
  </ImansPage>
</template>

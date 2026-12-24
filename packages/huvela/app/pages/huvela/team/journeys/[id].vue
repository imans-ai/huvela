<script setup lang="ts">
/**
 * One Journey of a report (`/huvela/team/journeys/[id]`): for an onboarding, choose the Buddy, fill
 * and release the First-day Brief, hold or skip a Check-in and recommend a trial outcome. The Work
 * Hand-over of an offboarding joins with its group.
 */
import { OnboardingPanel } from '../../../../areas/journeys';

definePageMeta({
  layout: 'shell',
  breadcrumb: [{ labelKey: 'huvela.nav.sections.team', to: '/huvela/team' }, { labelKey: 'huvela.journeys.nav.team_journeys', to: '/huvela/team/journeys' }, { labelKey: 'huvela.journeys.breadcrumbs.journey' }],
  permission: 'huvela.team.use',
});

const { t } = useI18n();
const route = useRoute();
</script>

<template>
  <ImansPage
    id="huvela-team-journeys-id"
    width="wide"
  >
    <div class="flex flex-col gap-4">
      <ImansPageIntro
        icon="i-lucide-route"
        :title="t('huvela.journeys.onboarding.team_title')"
        :description="t('huvela.journeys.onboarding.team_description')"
      />
      <OnboardingPanel :journey-id="String(route.params.id)" />
    </div>
  </ImansPage>
</template>

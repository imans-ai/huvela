<script setup lang="ts">
/**
 * For me › My journey, onboarding part ("Pages and navigation" `/huvela/me/journey`): the First-day
 * Brief once it is released and my Check-ins, where I write my own notes; and, where I am someone's
 * Buddy, their brief. The manager's onboardings of their reports are on Team journeys. Shows
 * nothing when I take part in no onboarding.
 */
import { computed } from 'vue';
import { useMyOnboardings } from './queries';
import OnboardingPanel from './OnboardingPanel.vue';

const { t } = useI18n();
const mine = useMyOnboardings();
const shown = computed(() => (mine.data ?? []).filter(item => item.as !== 'manager'));
</script>

<template>
  <div
    v-if="shown.length > 0"
    class="flex flex-col gap-8"
  >
    <section
      v-for="item in shown"
      :key="item.journeyId"
      class="flex flex-col gap-4"
    >
      <ImansSectionHeader
        :title="item.as === 'subject' ? t('huvela.journeys.onboarding.mine.own') : (item.personName ?? t('huvela.journeys.onboarding.hidden'))"
        :description="item.as === 'subject' ? undefined : t('huvela.journeys.onboarding.mine.buddy_description')"
      />
      <OnboardingPanel :journey-id="item.journeyId" />
    </section>
  </div>
</template>

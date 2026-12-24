<script setup lang="ts">
/**
 * One Journey (`/huvela/journeys/[id]`): its Phases, its Tasks on a day ruler and as a list, its
 * Journey Roles and Reference Dates; HR releases, moves a date, binds a role, adds a Task, waives
 * and cancels. An onboarding also shows its Buddy, First-day Brief, Check-ins and Trial Reviews as
 * HR's Grant allows.
 */
import { JourneyView, MoveKit, OnboardingPanel, useJourney } from '../../../areas/journeys';
import { HuvelaRegion } from '../../../kernel/screens';

definePageMeta({
  layout: 'shell',
  section: 'people',
  breadcrumb: [{ labelKey: 'huvela.journeys.nav.board', to: '/huvela/journeys' }, { labelKey: 'huvela.journeys.breadcrumbs.journey' }],
  permission: 'huvela.journeys.view',
});

const { t } = useI18n();
const route = useRoute();
const journey = useJourney(() => String(route.params.id));
</script>

<template>
  <ImansPage
    id="huvela-journeys-id"
    width="full"
  >
    <HuvelaRegion
      :query="journey"
      :not-found="{ title: t('huvela.journeys.engine.view.not_found_title'), description: t('huvela.journeys.engine.view.not_found_description') }"
    >
      <template #default="{ data }">
        <div class="flex flex-col gap-4">
          <ImansPageIntro
            icon="i-lucide-route"
            :title="data.personName ?? t('huvela.journeys.engine.hidden_name')"
            :description="t(`huvela.journeys.engine.kinds.${data.kind}`)"
          />
          <JourneyView
            :journey="data"
            @changed="journey.refresh()"
          />
          <MoveKit
            v-if="data.kind === 'move'"
            :journey-id="data.id"
          />
          <OnboardingPanel
            v-if="data.kind === 'onboarding' && data.state !== 'proposed'"
            :journey-id="data.id"
            @changed="journey.refresh()"
          />
        </div>
      </template>
    </HuvelaRegion>
  </ImansPage>
</template>

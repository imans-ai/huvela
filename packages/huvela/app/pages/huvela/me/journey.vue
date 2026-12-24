<script setup lang="ts">
/**
 * My onboarding or offboarding plan (`/huvela/me/journey`): the Journeys I am the subject of, as
 * Phases with their Tasks, and those where I hold a Journey Role; the released First-day Brief and
 * my Check-ins, or the brief of the newcomer I am the Buddy of. Alumni Membership joins with its
 * group.
 */
import { MyJourneys, MyOnboarding } from '../../../areas/journeys';

definePageMeta({
  layout: 'shell',
  breadcrumb: [{ labelKey: 'huvela.nav.sections.me', to: '/huvela/me' }, { labelKey: 'huvela.journeys.nav.my_journey' }],
  permission: 'huvela.self.use',
});
</script>

<template>
  <ImansPage
    id="huvela-me-journey"
    width="medium"
  >
    <div class="flex flex-col gap-8">
      <MyOnboarding />
      <MyJourneys />
    </div>
  </ImansPage>
</template>

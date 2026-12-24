<script setup lang="ts">
/**
 * Settings › Pay settings (`/huvela/settings/pay`): the Pay Schedules of each Legal Entity and the
 * Pay Elements with their classifications.
 */
import { PayElementsSection, PaySchedulesSection } from '../../../areas/pay';

definePageMeta({
  layout: 'shell',
  section: 'settings',
  breadcrumb: [{ labelKey: 'huvela.nav.sections.settings', to: '/huvela/settings' }, { labelKey: 'huvela.pay.nav.settings' }],
  permission: 'huvela.pay.configure',
});
</script>

<template>
  <ImansPage
    id="huvela-settings-pay"
    width="medium"
  >
    <div class="flex flex-col gap-10">
      <PaySchedulesSection />
      <PayElementsSection />
    </div>
  </ImansPage>
</template>

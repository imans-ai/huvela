<script setup lang="ts">
/**
 * Settings › Payroll settings (`/huvela/settings/payroll`): the Processor Engagements and their
 * codes, and the Input Mapping.
 */
import { EngagementsSection, MappingSection } from '../../../areas/payroll';

definePageMeta({
  layout: 'shell',
  section: 'settings',
  breadcrumb: [{ labelKey: 'huvela.nav.sections.settings', to: '/huvela/settings' }, { labelKey: 'huvela.payroll.nav.settings' }],
  permission: 'huvela.payroll.configure',
});
</script>

<template>
  <ImansPage
    id="huvela-settings-payroll"
    width="medium"
  >
    <div class="flex flex-col gap-10">
      <EngagementsSection />
      <MappingSection />
    </div>
  </ImansPage>
</template>

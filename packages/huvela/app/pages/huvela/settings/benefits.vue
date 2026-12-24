<script setup lang="ts">
import { BenefitSettings } from '../../../areas/benefits';

definePageMeta({
  layout: 'shell',
  section: 'settings',
  breadcrumb: [{ labelKey: 'huvela.nav.sections.settings', to: '/huvela/settings' }, { labelKey: 'huvela.benefits.nav.settings' }],
  permission: 'huvela.benefits.configure',
});
</script>

<template>
  <ImansPage
    id="huvela-settings-benefits"
    width="full"
  >
    <BenefitSettings />
  </ImansPage>
</template>

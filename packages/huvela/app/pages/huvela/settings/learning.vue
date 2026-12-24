<script setup lang="ts">
import { LearningRules } from '../../../areas/learning';
/**
 * Rules and thresholds, reminder days, certificate templates, Catalogs
 * (`/huvela/settings/learning`).
 */
definePageMeta({
  layout: 'shell',
  section: 'settings',
  breadcrumb: [{ labelKey: 'huvela.nav.sections.settings', to: '/huvela/settings' }, { labelKey: 'huvela.learning.nav.settings' }],
  permission: 'huvela.learning.configure',
});
</script>

<template>
  <ImansPage
    id="huvela-settings-learning"
    width="full"
  >
    <LearningRules />
  </ImansPage>
</template>

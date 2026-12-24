<script setup lang="ts">
import { GoalSettingsPanel } from '../../../areas/goals';

definePageMeta({
  layout: 'shell',
  section: 'settings',
  breadcrumb: [{ labelKey: 'huvela.nav.sections.settings', to: '/huvela/settings' }, { labelKey: 'huvela.goals.nav.settings' }],
  permission: 'huvela.goals.configure',
});
</script>

<template>
  <ImansPage
    id="huvela-settings-goals"
    width="full"
  >
    <GoalSettingsPanel />
  </ImansPage>
</template>

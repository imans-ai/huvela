<script setup lang="ts">
import { VariableWorkspace } from '../../../areas/compensation';
/**
 * My participations, targets and released awards (`/huvela/me/variable`).
 */
definePageMeta({
  layout: 'shell',
  breadcrumb: [{ labelKey: 'huvela.nav.sections.me', to: '/huvela/me' }, { labelKey: 'huvela.compensation.nav.my_variable' }],
  permission: 'huvela.self.use',
});
</script>

<template>
  <ImansPage
    id="huvela-me-variable"
    width="medium"
  >
    <VariableWorkspace mode="mine" />
  </ImansPage>
</template>

<script setup lang="ts">
/**
 * Compensation policies (`/huvela/compensation/policies`). The body is the `structures` group's
 * `PoliciesScreen`.
 */
import { PoliciesScreen } from '../../../areas/compensation';

definePageMeta({
  layout: 'shell',
  section: 'compensation',
  breadcrumb: [{ labelKey: 'huvela.compensation.nav.overview', to: '/huvela/compensation' }, { labelKey: 'huvela.compensation.nav.policies' }],
  permission: 'huvela.compensation.view',
});
</script>

<template>
  <ImansPage
    id="huvela-compensation-policies"
    width="medium"
  >
    <PoliciesScreen />
  </ImansPage>
</template>

<script setup lang="ts">
/**
 * Off-cycle Pay Changes (`/huvela/compensation/pay-changes`): `pay_change` proposals made outside a
 * Compensation Review, on their own route. The body is the `structures` group's `PayChangesScreen`.
 */
import { PayChangesScreen } from '../../../areas/compensation';

definePageMeta({
  layout: 'shell',
  section: 'compensation',
  breadcrumb: [{ labelKey: 'huvela.compensation.nav.overview', to: '/huvela/compensation' }, { labelKey: 'huvela.compensation.structures.nav.pay_changes' }],
  permission: 'huvela.pay_reviews.manage',
});
</script>

<template>
  <ImansPage
    id="huvela-compensation-pay-changes"
    width="full"
  >
    <PayChangesScreen />
  </ImansPage>
</template>

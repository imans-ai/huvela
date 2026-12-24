<script setup lang="ts">
/**
 * Pay-review Requests (`/huvela/compensation/requests`). The body is the `reviews` group's
 * `RequestsScreen`.
 */
import { RequestsScreen } from '../../../areas/compensation';

definePageMeta({
  layout: 'shell',
  section: 'compensation',
  breadcrumb: [{ labelKey: 'huvela.compensation.nav.overview', to: '/huvela/compensation' }, { labelKey: 'huvela.compensation.nav.requests' }],
  permission: 'huvela.pay_reviews.manage',
});
</script>

<template>
  <ImansPage
    id="huvela-compensation-requests"
    width="full"
  >
    <RequestsScreen />
  </ImansPage>
</template>

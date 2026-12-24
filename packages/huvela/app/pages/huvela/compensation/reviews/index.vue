<script setup lang="ts">
/**
 * Compensation Reviews (`/huvela/compensation/reviews`). The body is the `reviews` group's
 * `ReviewsScreen`.
 */
import { ReviewsScreen } from '../../../../areas/compensation';

definePageMeta({
  layout: 'shell',
  section: 'compensation',
  breadcrumb: [{ labelKey: 'huvela.compensation.nav.overview', to: '/huvela/compensation' }, { labelKey: 'huvela.compensation.nav.reviews' }],
  permission: 'huvela.pay_reviews.manage',
});
</script>

<template>
  <ImansPage
    id="huvela-compensation-reviews"
    width="full"
  >
    <ReviewsScreen />
  </ImansPage>
</template>

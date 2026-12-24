<script setup lang="ts">
/**
 * One Compensation Review (`/huvela/compensation/reviews/[id]`; tabs: setup, population, planners
 * and budget, calibration, packages, landing, letters). The body is the `reviews` group's
 * `ReviewScreen`.
 */
import { computed } from 'vue';
import { ReviewScreen } from '../../../../areas/compensation';

definePageMeta({
  layout: 'shell',
  section: 'compensation',
  breadcrumb: [{ labelKey: 'huvela.compensation.nav.overview', to: '/huvela/compensation' }, { labelKey: 'huvela.compensation.nav.reviews', to: '/huvela/compensation/reviews' }, { labelKey: 'huvela.compensation.breadcrumbs.review' }],
  permission: 'huvela.pay_reviews.manage',
});

const route = useRoute();
const reviewId = computed(() => String(route.params.id));
</script>

<template>
  <ImansPage
    id="huvela-compensation-review"
    width="full"
  >
    <ReviewScreen :review-id="reviewId" />
  </ImansPage>
</template>

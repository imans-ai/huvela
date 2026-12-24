<script setup lang="ts">
/**
 * The Compensation Reviews I plan in (`/huvela/team/reviews`): the `reviews` group's
 * `MyReviewsScreen`; each opens its worksheet.
 */
import { MyReviewsScreen } from '../../../../areas/compensation';

definePageMeta({
  layout: 'shell',
  breadcrumb: [{ labelKey: 'huvela.nav.sections.team', to: '/huvela/team' }, { labelKey: 'huvela.compensation.reviews.nav.team_reviews' }],
  permission: 'huvela.pay_reviews.plan',
});
</script>

<template>
  <ImansPage
    id="huvela-team-reviews"
    width="semi"
  >
    <MyReviewsScreen />
  </ImansPage>
</template>

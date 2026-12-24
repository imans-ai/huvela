<script setup lang="ts">
/**
 * A new Compensation Review (`/huvela/compensation/reviews/new`): the `reviews` group's
 * `ReviewForm`; once saved, the review's own page opens.
 */
import { ReviewForm } from '../../../../areas/compensation';

definePageMeta({
  layout: 'shell',
  section: 'compensation',
  breadcrumb: [{ labelKey: 'huvela.compensation.nav.overview', to: '/huvela/compensation' }, { labelKey: 'huvela.compensation.nav.reviews', to: '/huvela/compensation/reviews' }, { labelKey: 'huvela.compensation.breadcrumbs.new_review' }],
  permission: 'huvela.pay_reviews.manage',
});

const router = useRouter();

async function onSaved(id: string) {
  await router.push(`/huvela/compensation/reviews/${id}`);
}
</script>

<template>
  <ImansPage
    id="huvela-compensation-review-new"
    width="medium"
  >
    <ReviewForm
      :review="null"
      @saved="onSaved"
    />
  </ImansPage>
</template>

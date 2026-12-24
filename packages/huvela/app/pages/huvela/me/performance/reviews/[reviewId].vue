<script setup lang="ts">
/**
 * My review (`/huvela/me/performance/reviews/[reviewId]`): its stage and my form while it runs
 * ("results are being finalised"); from release the Result Document and the acknowledgement, one
 * button that does not mean agreement, with an optional reply. Another person's review is "not
 * found".
 */
import { computed } from 'vue';
import { ReviewWorkspace, useReview } from '../../../../../areas/performance';
import { HuvelaRegion } from '../../../../../kernel/screens';

definePageMeta({
  layout: 'shell',
  breadcrumb: [{ labelKey: 'huvela.nav.sections.me', to: '/huvela/me' }, { labelKey: 'huvela.performance.nav.my_performance', to: '/huvela/me/performance' }, { labelKey: 'huvela.performance.breadcrumbs.review' }],
  permission: 'huvela.self.use',
});

const { t } = useI18n();
const route = useRoute();
const reviewId = computed(() => String(route.params.reviewId));
const review = useReview(reviewId);
</script>

<template>
  <ImansPage
    id="huvela-me-performance-review"
    width="medium"
    :title="review.data?.reviewee.displayName"
  >
    <HuvelaRegion
      :query="review"
      :not-found="{ title: t('huvela.performance.review.not_found.title'), description: t('huvela.performance.review.not_found.description') }"
    >
      <template #default="{ data }">
        <UButton
          v-if="data.role === 'reviewee' && data.result"
          :to="{ path: '/huvela/me/growth/plan', query: { review: reviewId } }"
          :label="t('huvela.performance.development.proposal.open')"
          icon="i-lucide-clipboard-list"
          color="neutral"
          variant="outline"
        />
        <ReviewWorkspace
          :review="data"
          @changed="review.refresh()"
        />
      </template>
    </HuvelaRegion>
  </ImansPage>
</template>

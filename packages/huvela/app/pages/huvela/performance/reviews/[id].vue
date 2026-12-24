<script setup lang="ts">
/**
 * HR's view of one review (`/huvela/performance/reviews/[id]`), under a Grant with the
 * `performance` class: the submitted answers, who answered (with "return to the author" while the
 * review is not released), the Computed Value from the Conclusion on, the Conclusion and the
 * released result. HR's own review is "not found" (a Grant never applies to the actor's own data).
 */
import { computed } from 'vue';
import { ReviewWorkspace, useReview } from '../../../../areas/performance';
import { HuvelaRegion } from '../../../../kernel/screens';

definePageMeta({
  layout: 'shell',
  section: 'talent',
  breadcrumb: [{ labelKey: 'huvela.performance.nav.overview', to: '/huvela/performance' }, { labelKey: 'huvela.performance.breadcrumbs.review' }],
  permission: 'huvela.performance.view',
});

const { t } = useI18n();
const route = useRoute();
const reviewId = computed(() => String(route.params.id));
const review = useReview(reviewId);
</script>

<template>
  <ImansPage
    id="huvela-performance-review"
    width="semi"
    :title="review.data?.reviewee.displayName"
  >
    <HuvelaRegion
      :query="review"
      :not-found="{ title: t('huvela.performance.review.not_found.title'), description: t('huvela.performance.review.not_found.description') }"
    >
      <template #default="{ data }">
        <ReviewWorkspace
          :review="data"
          @changed="review.refresh()"
        />
      </template>
    </HuvelaRegion>
  </ImansPage>
</template>

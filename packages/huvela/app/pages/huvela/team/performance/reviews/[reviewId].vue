<script setup lang="ts">
/**
 * The Reviewing Manager's workspace (`/huvela/team/performance/reviews/[reviewId]`): my form, who
 * answered, the self and manager answers, the Computed Value with the suggestion from the
 * Conclusion on, the Conclusion, the release and the conversation. A line manager who does not
 * conduct the review sees its stage and, once released, the Result Summary; a manager higher up the
 * line sees the stage only.
 */
import { computed } from 'vue';
import { ReviewWorkspace, useReview } from '../../../../../areas/performance';
import { HuvelaRegion } from '../../../../../kernel/screens';

definePageMeta({
  layout: 'shell',
  breadcrumb: [{ labelKey: 'huvela.nav.sections.team', to: '/huvela/team' }, { labelKey: 'huvela.performance.nav.team_performance', to: '/huvela/team/performance' }, { labelKey: 'huvela.performance.breadcrumbs.review' }],
  permission: 'huvela.team.use',
});

const { t } = useI18n();
const route = useRoute();
const reviewId = computed(() => String(route.params.reviewId));
const review = useReview(reviewId);
</script>

<template>
  <ImansPage
    id="huvela-team-performance-review"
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

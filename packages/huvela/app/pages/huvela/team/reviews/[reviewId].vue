<script setup lang="ts">
/**
 * The planner's worksheet, pools and outcomes to communicate (`/huvela/team/reviews/[reviewId]`):
 * the `reviews` group's `ReviewWorksheet`. Desktop; a readable summary on a phone.
 */
import { computed } from 'vue';
import { HuvelaRegion } from '../../../../kernel/screens';
import { ReviewWorksheet, useWorksheet } from '../../../../areas/compensation';

definePageMeta({
  layout: 'shell',
  breadcrumb: [{ labelKey: 'huvela.nav.sections.team', to: '/huvela/team' }, { labelKey: 'huvela.compensation.reviews.nav.team_reviews', to: '/huvela/team/reviews' }, { labelKey: 'huvela.compensation.breadcrumbs.worksheet' }],
  permission: 'huvela.pay_reviews.plan',
});

const { t } = useI18n();
const route = useRoute();
const reviewId = computed(() => String(route.params.reviewId));
const sheet = useWorksheet(reviewId);
</script>

<template>
  <ImansPage
    id="huvela-team-review"
    width="full"
  >
    <HuvelaRegion
      :query="sheet"
      :empty="{ icon: 'i-lucide-users', title: t('huvela.compensation.reviews.worksheet.empty.title'), description: t('huvela.compensation.reviews.worksheet.empty.description') }"
    >
      <template #default="{ data }">
        <div class="flex flex-col gap-2">
          <h2 class="text-lg font-medium text-highlighted">
            {{ data.review.name }}
          </h2>
          <p class="text-sm text-muted">
            {{ t('huvela.compensation.reviews.worksheet.intro') }}
          </p>
        </div>
        <ReviewWorksheet
          class="mt-6"
          :view="data"
          @changed="sheet.refresh()"
        />
      </template>
    </HuvelaRegion>
  </ImansPage>
</template>

<script setup lang="ts">
/**
 * The Compensation Reviews compensation manages (`/huvela/compensation/reviews`): each with its
 * state, period, effective date and how many people it holds; a row opens the review. A new review
 * starts as a draft (`/huvela/compensation/reviews/new`).
 */
import { computed } from 'vue';
import { HuvelaRegion, HuvelaTable } from '../../../kernel/screens';
import type { ReviewState, ReviewSummary } from './model';
import { useReviews } from './queries';

const { t, locale } = useI18n();
const reviews = useReviews();
const dateFormat = computed(() => new Intl.DateTimeFormat(locale.value, { dateStyle: 'medium', timeZone: 'UTC' }));
const formatDate = (date: string) => dateFormat.value.format(new Date(`${date}T00:00:00Z`));

const STATE_COLOR: Record<ReviewState, 'neutral' | 'info' | 'success' | 'error' | 'warning'> = {
  draft: 'neutral',
  planning: 'info',
  calibration: 'info',
  in_approval: 'warning',
  approved: 'success',
  closed: 'neutral',
  cancelled: 'error',
};

const columns = computed(() => [
  { accessorKey: 'name', header: t('huvela.compensation.reviews.list.name') },
  { id: 'state', header: t('huvela.compensation.reviews.list.state') },
  { id: 'period', header: t('huvela.compensation.reviews.list.period') },
  { id: 'effective', header: t('huvela.compensation.reviews.list.effective') },
  { id: 'participants', header: t('huvela.compensation.reviews.list.participants') },
]);
const linkOf = (review: ReviewSummary) => `/huvela/compensation/reviews/${review.id}`;
</script>

<template>
  <div class="flex flex-col gap-6">
    <ImansToolbar>
      <template #actions>
        <UButton
          to="/huvela/compensation/reviews/new"
          :label="t('huvela.compensation.reviews.list.new')"
          icon="i-lucide-plus"
        />
      </template>
    </ImansToolbar>
    <HuvelaRegion
      :query="reviews"
      :empty="{ icon: 'i-lucide-trending-up', title: t('huvela.compensation.reviews.list.empty.title'), description: t('huvela.compensation.reviews.list.empty.description') }"
    >
      <template #default="{ data }">
        <HuvelaTable
          :data="data"
          :caption="t('huvela.compensation.nav.reviews')"
        >
          <template #table>
            <UTable
              :data="[...data]"
              :columns="columns"
              :caption="t('huvela.compensation.nav.reviews')"
            >
              <template #name-cell="{ row }">
                <UButton
                  :to="linkOf(row.original)"
                  :label="row.original.name"
                  color="neutral"
                  variant="link"
                />
              </template>
              <template #state-cell="{ row }">
                <UBadge
                  :label="t(`huvela.compensation.reviews.states.${row.original.state}`)"
                  :color="STATE_COLOR[row.original.state]"
                  variant="subtle"
                />
              </template>
              <template #period-cell="{ row }">
                {{ formatDate(row.original.periodFrom) }} – {{ formatDate(row.original.periodTo) }}
              </template>
              <template #effective-cell="{ row }">
                {{ formatDate(row.original.effectiveDate) }}
              </template>
              <template #participants-cell="{ row }">
                <span class="tabular-nums">{{ row.original.participants }}</span>
              </template>
            </UTable>
          </template>
          <template #card="{ row }">
            <NuxtLink
              :to="linkOf(row)"
              class="flex min-h-16 flex-col gap-1"
            >
              <span class="font-medium text-highlighted">{{ row.name }}</span>
              <span class="text-sm text-muted">{{ t(`huvela.compensation.reviews.states.${row.state}`) }} · {{ formatDate(row.effectiveDate) }}</span>
              <span class="text-xs text-muted">{{ t('huvela.compensation.reviews.population.count', { count: row.participants }, row.participants) }}</span>
            </NuxtLink>
          </template>
        </HuvelaTable>
      </template>
    </HuvelaRegion>
  </div>
</template>

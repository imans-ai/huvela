<script setup lang="ts">
/**
 * The Compensation Reviews the viewer plans in (`/huvela/team/reviews`): a list of large rows, each
 * opening its worksheet. Works on a phone; the worksheet itself is a desktop screen with a summary
 * on a phone. A viewer who plans in no review sees why the page is empty.
 */
import { computed } from 'vue';
import { HuvelaRegion } from '../../../kernel/screens';
import { useMyWorksheets } from './queries';

const { t, locale } = useI18n();
const reviews = useMyWorksheets();
const dateFormat = computed(() => new Intl.DateTimeFormat(locale.value, { dateStyle: 'medium', timeZone: 'UTC' }));
const formatDate = (date: string) => dateFormat.value.format(new Date(`${date}T00:00:00Z`));
</script>

<template>
  <HuvelaRegion
    :query="reviews"
    :empty="{ icon: 'i-lucide-trending-up', title: t('huvela.compensation.reviews.team.empty.title'), description: t('huvela.compensation.reviews.team.empty.description') }"
  >
    <template #default="{ data }">
      <ul class="flex flex-col divide-y divide-default">
        <li
          v-for="review in data"
          :key="review.id"
        >
          <NuxtLink
            :to="`/huvela/team/reviews/${review.id}`"
            class="flex min-h-16 flex-col justify-center gap-1 py-3"
          >
            <span class="font-medium text-highlighted">{{ review.name }}</span>
            <span class="text-sm text-muted">{{ t(`huvela.compensation.reviews.states.${review.state}`) }} · {{ t('huvela.compensation.reviews.team.effective', { date: formatDate(review.effectiveDate) }) }}</span>
          </NuxtLink>
        </li>
      </ul>
    </template>
  </HuvelaRegion>
</template>

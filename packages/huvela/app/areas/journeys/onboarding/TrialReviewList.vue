<script setup lang="ts">
/**
 * HR's worklist of Trial Reviews ("Trial Reviews due" on the board): the soonest term end first,
 * with the day a decision is due, the manager's recommendation and whether HR was escalated. HR
 * decides in the Approval Case from the Inbox; each row opens the onboarding.
 */
import { computed, ref } from 'vue';
import { HuvelaRegion } from '../../../kernel/screens';
import { useTimeFormat } from '../../../kernel/time';
import { useTrialReviews } from './queries';
import type { TrialReviewState, TrialReviewView } from './types';

const { t } = useI18n();
const format = useTimeFormat();
const link = resolveComponent('NuxtLink');

const FILTERS = ['pending', 'decided', 'lapsed'] as const;
type Filter = (typeof FILTERS)[number];
const filter = ref<Filter>('pending');
const state = computed<TrialReviewState | null>(() => (filter.value === 'pending' ? null : filter.value));
const reviews = useTrialReviews(state);

const filterItems = computed(() => FILTERS.map(value => ({ value, label: t(`huvela.journeys.onboarding.trial.filters.${value}`) })));

const STATE_COLORS: Record<TrialReviewState, 'info' | 'warning' | 'success' | 'neutral'> = { open: 'info', recommended: 'warning', decided: 'success', lapsed: 'neutral' };
const linkOf = (review: TrialReviewView) => (review.journeyId ? `/huvela/journeys/${review.journeyId}` : undefined);
</script>

<template>
  <div class="flex flex-col gap-4">
    <div class="flex flex-wrap items-center gap-2">
      <USelect
        v-model="filter"
        :items="filterItems"
        :aria-label="t('huvela.journeys.onboarding.trial.filter')"
        class="w-full @3xl:w-64"
      />
    </div>
    <HuvelaRegion
      :query="reviews"
      :empty="{ icon: 'i-lucide-gavel', title: t('huvela.journeys.onboarding.trial.empty_title'), description: t('huvela.journeys.onboarding.trial.empty_description') }"
    >
      <template #default="{ data: rows }">
        <ul
          role="list"
          class="flex flex-col divide-y divide-default"
        >
          <li
            v-for="review in rows"
            :key="review.id"
          >
            <component
              :is="linkOf(review) ? link : 'div'"
              :to="linkOf(review)"
              class="flex min-h-16 flex-col gap-1 py-3"
            >
              <span class="flex flex-wrap items-center gap-2">
                <span class="font-medium text-highlighted">{{ review.personName ?? t('huvela.journeys.onboarding.hidden') }}</span>
                <UBadge
                  :label="t(`huvela.journeys.onboarding.trial_states.${review.state}`)"
                  :color="STATE_COLORS[review.state]"
                  variant="subtle"
                />
                <UBadge
                  v-if="review.escalated && (review.state === 'open' || review.state === 'recommended')"
                  icon="i-lucide-bell-ring"
                  :label="t('huvela.journeys.onboarding.trial.escalated')"
                  color="warning"
                  variant="outline"
                />
              </span>
              <span class="text-sm text-muted">
                {{ t('huvela.journeys.onboarding.trial.term', { sequence: review.sequence, date: format.date(review.termEnd) }) }}
                <template v-if="review.state === 'open' || review.state === 'recommended'">
                  · {{ t('huvela.journeys.onboarding.trial.decide_by', { date: format.date(review.decideBy) }) }}
                </template>
              </span>
              <span
                v-if="review.recommendation"
                class="text-sm text-default"
              >
                {{ review.extendTo
                  ? t('huvela.journeys.onboarding.trial.recommended_extend', { date: format.date(review.extendTo) })
                  : t('huvela.journeys.onboarding.trial.recommended', { outcome: t(`huvela.journeys.onboarding.trial_outcomes.${review.recommendation}`) }) }}
              </span>
              <span
                v-if="review.state === 'decided' && review.outcome"
                class="text-sm text-default"
              >{{ t('huvela.journeys.onboarding.trial.decided', { outcome: t(`huvela.journeys.onboarding.trial_outcomes.${review.outcome}`) }) }}</span>
            </component>
          </li>
        </ul>
      </template>
    </HuvelaRegion>
  </div>
</template>

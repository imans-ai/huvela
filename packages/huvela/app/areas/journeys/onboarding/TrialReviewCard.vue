<script setup lang="ts">
/**
 * The Trial Reviews of a relationship: one per trial term, opened before the term ends. The manager
 * recommends and HR decides through an Approval Case; silence decides nothing (an undecided review
 * lapses after the end, and HR records what happened).
 */
import { ref } from 'vue';
import { useTimeFormat } from '../../../kernel/time';
import TrialRecommendForm from './TrialRecommendForm.vue';
import type { TrialReviewState, TrialReviewView } from './types';

defineProps<{ reviews: readonly TrialReviewView[]; mayRecommend: boolean }>();
const emit = defineEmits<{ changed: [] }>();

const { t } = useI18n();
const format = useTimeFormat();
const selected = ref<TrialReviewView | null>(null);
const recommending = ref(false);

const STATE_COLORS: Record<TrialReviewState, 'info' | 'warning' | 'success' | 'neutral'> = { open: 'info', recommended: 'warning', decided: 'success', lapsed: 'neutral' };

function recommend(review: TrialReviewView): void {
  selected.value = review;
  recommending.value = true;
}
</script>

<template>
  <section class="flex flex-col gap-3">
    <ImansSectionHeader
      :title="t('huvela.journeys.onboarding.trial.title')"
      :description="t('huvela.journeys.onboarding.trial.description')"
    />
    <p
      v-if="reviews.length === 0"
      class="text-sm text-muted"
    >
      {{ t('huvela.journeys.onboarding.trial.none') }}
    </p>
    <ul
      v-else
      role="list"
      class="flex flex-col divide-y divide-default"
    >
      <li
        v-for="review in reviews"
        :key="review.id"
        class="flex min-h-16 flex-col gap-2 py-3"
      >
        <div class="flex flex-wrap items-center gap-2">
          <span class="font-medium text-highlighted">{{ t('huvela.journeys.onboarding.trial.term', { sequence: review.sequence, date: format.date(review.termEnd) }) }}</span>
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
        </div>
        <p class="text-sm text-muted">
          <template v-if="review.state === 'decided' && review.outcome">
            {{ t('huvela.journeys.onboarding.trial.decided', { outcome: t(`huvela.journeys.onboarding.trial_outcomes.${review.outcome}`) }) }}
          </template>
          <template v-else-if="review.state === 'lapsed'">
            {{ t('huvela.journeys.onboarding.trial.lapsed') }}
          </template>
          <template v-else>
            {{ t('huvela.journeys.onboarding.trial.decide_by', { date: format.date(review.decideBy) }) }}
          </template>
        </p>
        <p
          v-if="review.recommendation"
          class="text-sm text-default"
        >
          {{ review.extendTo
            ? t('huvela.journeys.onboarding.trial.recommended_extend', { date: format.date(review.extendTo) })
            : t('huvela.journeys.onboarding.trial.recommended', { outcome: t(`huvela.journeys.onboarding.trial_outcomes.${review.recommendation}`) }) }}
          <span
            v-if="review.recommendationNote"
            class="block whitespace-pre-line text-muted"
          >{{ review.recommendationNote }}</span>
        </p>
        <div
          v-if="mayRecommend && (review.state === 'open' || review.state === 'recommended')"
          class="flex flex-wrap gap-2"
        >
          <UButton
            :label="review.recommendation ? t('huvela.journeys.onboarding.trial.change') : t('huvela.journeys.onboarding.trial.recommend')"
            icon="i-lucide-gavel"
            :color="review.recommendation ? 'neutral' : 'primary'"
            :variant="review.recommendation ? 'outline' : 'solid'"
            @click="recommend(review)"
          />
        </div>
      </li>
    </ul>
    <TrialRecommendForm
      v-model:open="recommending"
      :review="selected"
      @saved="emit('changed')"
    />
  </section>
</template>

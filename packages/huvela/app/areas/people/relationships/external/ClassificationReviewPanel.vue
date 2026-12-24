<script setup lang="ts">
/**
 * The Classification Review of a contractor or an external worker: confidential, under its own
 * Permission, never shown to the Contract Coordinator (the server refuses it). The latest review
 * with its answers, conclusion and next review date; earlier ones folded; starting a review and
 * answering the open one in a slideover, where the reviewer may also conclude it.
 *
 * The questions are a documented default awaiting specialist validation, and the panel says so.
 * Nothing is concluded from the answers: the count of `yes` answers is shown as a number, and the
 * conclusion and outcome are the reviewer's.
 */
import { computed, ref } from 'vue';
import { HuvelaRegion } from '../../../../kernel/screens';
import { useTimeFormat } from '../../../../kernel/time';
import ClassificationReviewForm from './ClassificationReviewForm.vue';
import { useClassificationReviews } from './queries';
import type { ClassificationReview } from './types';

const props = defineProps<{ relationshipId: string }>();
const emit = defineEmits<{ changed: [] }>();

const { t } = useI18n();
const format = useTimeFormat();
const reviews = useClassificationReviews(() => props.relationshipId);
const latest = computed<ClassificationReview | null>(() => reviews.data?.reviews[0] ?? null);
const earlier = computed(() => reviews.data?.reviews.slice(1) ?? []);
const formOpen = ref(false);

const answerLabel = (review: ClassificationReview, code: string) => {
  const answer = review.answers[code];
  return answer ? t(`huvela.people.relationships_external.review.answers.${answer.answer}`) : t('huvela.people.relationships_external.engagement.none');
};

async function saved() {
  await reviews.refresh();
  emit('changed');
}

const empty = computed(() => ({
  icon: 'i-lucide-clipboard-check',
  title: t('huvela.people.relationships_external.review.empty_title'),
  description: t('huvela.people.relationships_external.review.empty_description'),
}));
</script>

<template>
  <section class="flex flex-col gap-4 rounded-md border border-default p-4">
    <ImansSectionHeader
      :title="t('huvela.people.relationships_external.review.title')"
      :description="t('huvela.people.relationships_external.review.description')"
    >
      <template #actions>
        <UButton
          v-if="reviews.data"
          :label="latest?.state === 'open' ? t('huvela.people.relationships_external.review.continue') : t('huvela.people.relationships_external.review.open')"
          icon="i-lucide-clipboard-pen"
          color="neutral"
          variant="outline"
          @click="formOpen = true"
        />
      </template>
    </ImansSectionHeader>
    <p class="text-sm text-muted">
      {{ t('huvela.people.relationships_external.review.default_questions') }}
    </p>
    <HuvelaRegion
      :query="reviews"
      :empty="empty"
    >
      <template #default="{ data }">
        <div class="flex flex-col gap-4">
          <p
            class="text-sm"
            :class="data.due ? 'text-warning' : 'text-muted'"
            role="status"
          >
            {{ data.due || !latest?.nextReviewOn ? t('huvela.people.relationships_external.review.due') : t('huvela.people.relationships_external.review.not_due', { date: format.date(latest.nextReviewOn) }) }}
          </p>
          <div
            v-if="latest"
            class="flex flex-col gap-3"
          >
            <div class="flex flex-wrap items-center gap-2">
              <UBadge
                :label="t(`huvela.people.relationships_external.review.states.${latest.state}`)"
                :color="latest.state === 'open' ? 'warning' : 'neutral'"
                variant="subtle"
              />
              <span class="text-sm text-muted">
                {{ t('huvela.people.relationships_external.review.reviewer', { name: latest.reviewerName }) }}
              </span>
              <span
                v-if="latest.reviewedOn"
                class="text-sm text-muted"
              >
                {{ t('huvela.people.relationships_external.review.reviewed_on', { date: format.date(latest.reviewedOn) }) }}
              </span>
            </div>
            <p class="text-sm text-highlighted">
              {{ t('huvela.people.relationships_external.review.indicators', latest.indicators) }} ·
              {{ t('huvela.people.relationships_external.review.unanswered', latest.unanswered.length) }}
            </p>
            <dl class="flex flex-col">
              <div
                v-for="question in data.questions"
                :key="question.code"
                class="flex flex-col gap-1 border-b border-default py-2 last:border-b-0 @3xl:flex-row @3xl:justify-between @3xl:gap-6"
              >
                <dt class="text-sm text-muted">
                  {{ t(`huvela.people.relationships_external.review.questions.${question.code}`) }}
                </dt>
                <dd class="flex flex-col text-highlighted @3xl:items-end">
                  <span>{{ answerLabel(latest, question.code) }}</span>
                  <span
                    v-if="latest.answers[question.code]?.note"
                    class="text-sm text-muted"
                  >{{ latest.answers[question.code]?.note }}</span>
                </dd>
              </div>
            </dl>
            <div
              v-if="latest.state === 'concluded'"
              class="flex flex-col gap-1"
            >
              <p class="text-sm text-muted">
                {{ t('huvela.people.relationships_external.review.outcome') }}
              </p>
              <p class="text-highlighted">
                {{ latest.outcome ? t(`huvela.people.relationships_external.review.outcomes.${latest.outcome}`) : '' }}
              </p>
              <p class="text-sm text-muted">
                {{ t('huvela.people.relationships_external.review.conclusion') }}
              </p>
              <p class="whitespace-pre-line text-highlighted">
                {{ latest.conclusion }}
              </p>
            </div>
          </div>
          <details v-if="earlier.length > 0">
            <summary class="cursor-pointer text-sm font-medium text-highlighted">
              {{ t('huvela.people.relationships_external.review.history', { count: earlier.length }) }}
            </summary>
            <ol class="mt-2 flex flex-col">
              <li
                v-for="review in earlier"
                :key="review.id"
                class="flex flex-col gap-1 border-b border-default py-2 last:border-b-0"
              >
                <span class="text-highlighted">
                  {{ review.outcome ? t(`huvela.people.relationships_external.review.outcomes.${review.outcome}`) : t(`huvela.people.relationships_external.review.states.${review.state}`) }}
                </span>
                <span class="text-sm text-muted">
                  {{ review.reviewedOn ? t('huvela.people.relationships_external.review.reviewed_on', { date: format.date(review.reviewedOn) }) : '' }}
                  · {{ t('huvela.people.relationships_external.review.reviewer', { name: review.reviewerName }) }}
                </span>
              </li>
            </ol>
          </details>
        </div>
      </template>
    </HuvelaRegion>
    <ClassificationReviewForm
      v-if="reviews.data"
      v-model:open="formOpen"
      :relationship-id="relationshipId"
      :questions="reviews.data.questions"
      :outcomes="reviews.data.outcomes"
      :review="latest?.state === 'open' ? latest : null"
      @saved="saved"
    />
  </section>
</template>

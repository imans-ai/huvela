<script setup lang="ts">
/**
 * Answers a Classification Review in a slideover: one answer per question (yes, no, not known)
 * with the facts behind it; starting a review when none is open. With "Conclude review" on, every
 * question needs an answer and the reviewer writes the conclusion, chooses the outcome and may move
 * the next review date (a year by default); a concluded review never changes.
 */
import { computed, ref, watch } from 'vue';
import { useOpenClassificationReview, useRecordClassificationReview } from './queries';
import { ANSWERS, type Answer, type ClassificationReview, type ReviewOutcome, answerDraft, answersPayload } from './types';

const props = defineProps<{
  relationshipId: string;
  questions: readonly { readonly code: string; readonly element: string }[];
  outcomes: readonly ReviewOutcome[];
  /** The open review to continue; `null` starts a new one. */
  review: ClassificationReview | null;
}>();
const emit = defineEmits<{ saved: [] }>();
const open = defineModel<boolean>('open', { default: false });

const { t } = useI18n();
const formId = 'relationships-external-review';
const answers = ref<Record<string, { answer: Answer | null; note: string }>>({});
const conclude = ref(false);
const conclusion = ref('');
const outcome = ref<ReviewOutcome | undefined>(undefined);
const nextReviewOn = ref('');
const formError = ref<string | null>(null);

watch(open, (opened) => {
  if (!opened) return;
  answers.value = answerDraft(props.questions, props.review?.answers ?? {});
  conclude.value = false;
  conclusion.value = '';
  outcome.value = undefined;
  nextReviewOn.value = '';
  formError.value = null;
});

const opening = useOpenClassificationReview(() => props.relationshipId);
const reviewId = ref('');
const recording = useRecordClassificationReview(reviewId);
const pending = computed(() => opening.pending || recording.pending);

const answerItems = computed(() => ANSWERS.map(value => ({ value, label: t(`huvela.people.relationships_external.review.answers.${value}`) })));
const outcomeItems = computed(() => props.outcomes.map(value => ({ value, label: t(`huvela.people.relationships_external.review.outcomes.${value}`) })));

function setAnswer(code: string, value: Answer) {
  const entry = answers.value[code] ?? { answer: null, note: '' };
  answers.value = { ...answers.value, [code]: { ...entry, answer: value } };
}

function setNote(code: string, value: string) {
  const entry = answers.value[code] ?? { answer: null, note: '' };
  answers.value = { ...answers.value, [code]: { ...entry, note: value } };
}

async function onSubmit() {
  formError.value = null;
  const payload = answersPayload(answers.value);
  let current = props.review;
  if (current === null) {
    const opened = await opening.run({ answers: payload });
    if (!opened) {
      formError.value = opening.message ?? null;
      return;
    }
    current = opened;
    if (!conclude.value) {
      open.value = false;
      emit('saved');
      return;
    }
  }
  reviewId.value = current.id;
  const saved = await recording.run({
    answers: payload,
    conclude: conclude.value,
    conclusion: conclude.value ? conclusion.value.trim() || null : null,
    outcome: conclude.value ? outcome.value ?? null : null,
    nextReviewOn: conclude.value && nextReviewOn.value ? nextReviewOn.value : null,
  }, { expectedVersion: current.version });
  if (!saved) {
    formError.value = recording.message ?? null;
    emit('saved');
    return;
  }
  open.value = false;
  emit('saved');
}
</script>

<template>
  <ImansFormSlideover
    v-model:open="open"
    :title="t('huvela.people.relationships_external.review.title')"
    :form-id="formId"
    :submit-label="conclude ? t('huvela.people.relationships_external.review.conclude') : t('huvela.people.relationships_external.review.save')"
    :loading="pending"
    :dirty="true"
  >
    <template #intro>
      {{ t('huvela.people.relationships_external.review.default_questions') }}
    </template>
    <form
      :id="formId"
      class="flex flex-col gap-6"
      @submit.prevent="onSubmit"
    >
      <fieldset
        v-for="question in questions"
        :key="question.code"
        class="flex flex-col gap-2"
      >
        <legend class="text-sm font-medium text-highlighted">
          {{ t(`huvela.people.relationships_external.review.questions.${question.code}`) }}
        </legend>
        <p class="text-xs text-muted">
          {{ t(`huvela.people.relationships_external.review.elements.${question.element}`) }}
        </p>
        <URadioGroup
          :model-value="answers[question.code]?.answer ?? undefined"
          orientation="horizontal"
          :items="answerItems"
          @update:model-value="setAnswer(question.code, $event as Answer)"
        />
        <UFormField
          :name="`answers.${question.code}.note`"
          :label="t('huvela.people.relationships_external.review.note')"
        >
          <UTextarea
            :model-value="answers[question.code]?.note ?? ''"
            class="w-full"
            :rows="2"
            @update:model-value="setNote(question.code, String($event))"
          />
        </UFormField>
      </fieldset>
      <USwitch
        v-model="conclude"
        :label="t('huvela.people.relationships_external.review.conclude')"
      />
      <template v-if="conclude">
        <UFormField
          name="conclusion"
          :label="t('huvela.people.relationships_external.review.conclusion')"
          :description="t('huvela.people.relationships_external.review.conclusion_help')"
          required
        >
          <UTextarea
            v-model="conclusion"
            class="w-full"
            :rows="4"
          />
        </UFormField>
        <UFormField
          name="outcome"
          :label="t('huvela.people.relationships_external.review.outcome')"
          required
        >
          <USelect
            v-model="outcome"
            class="w-full"
            :items="outcomeItems"
          />
        </UFormField>
        <UFormField
          name="nextReviewOn"
          :label="t('huvela.people.relationships_external.review.next_review')"
          :description="t('huvela.people.relationships_external.review.next_review_help')"
        >
          <UInput
            v-model="nextReviewOn"
            type="date"
            class="w-full"
          />
        </UFormField>
      </template>
      <ImansFormError :message="formError" />
    </form>
  </ImansFormSlideover>
</template>

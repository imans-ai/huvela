<script setup lang="ts">
/**
 * The manager's recommendation on a Trial Review: extend the trial (to a later end, which the
 * Country Pack validates), keep the person after the trial, or end the contract at the term. HR
 * decides through an Approval Case; a new recommendation replaces the open one.
 */
import { computed, watch } from 'vue';
import { z } from 'zod';
import { useTimeFormat } from '../../../kernel/time';
import { useOnboardingCommands } from './queries';
import { TRIAL_OUTCOMES, type TrialOutcome, type TrialReviewView } from './types';

const props = defineProps<{ review: TrialReviewView | null }>();
const emit = defineEmits<{ saved: [] }>();
const open = defineModel<boolean>('open', { default: false });

const { t } = useI18n();
const format = useTimeFormat();
const commands = useOnboardingCommands();

interface RecommendState {
  outcome: TrialOutcome;
  extendTo: string;
  note: string;
  citePerformance: boolean;
}

const schema = z.object({
  outcome: z.enum(TRIAL_OUTCOMES),
  extendTo: z.string(),
  note: z.string().max(2000),
  citePerformance: z.boolean(),
}).refine(value => value.outcome !== 'extend' || value.extendTo !== '', { path: ['extendTo'], message: 'required' });

const initial = (): RecommendState => ({ outcome: props.review?.recommendation ?? 'keep', extendTo: props.review?.extendTo ?? '', note: props.review?.recommendationNote ?? '', citePerformance: false });
const form = useImansForm(schema, initial());

watch(open, (opened) => {
  if (opened) form.reset(initial());
});

const outcomeItems = computed(() => TRIAL_OUTCOMES.map(value => ({ value, label: t(`huvela.journeys.onboarding.trial_outcomes.${value}`) })));

async function onSubmit(): Promise<void> {
  if (!props.review) return;
  const note = form.state.note.trim();
  const saved = await commands.recommend.run({
    trialReviewId: props.review.id,
    outcome: form.state.outcome,
    extendTo: form.state.outcome === 'extend' ? form.state.extendTo : null,
    note: note === '' ? null : note,
    resultVersionId: form.state.citePerformance ? props.review.performanceEvidence?.versionId : undefined,
  }, { expectedVersion: props.review.version });
  if (!saved) {
    form.formError.value = commands.recommend.message ?? null;
    return;
  }
  form.markSaved();
  open.value = false;
  emit('saved');
}
</script>

<template>
  <ImansFormSlideover
    v-model:open="open"
    :title="t('huvela.journeys.onboarding.trial.recommend_title')"
    :form-id="form.id"
    :submit-label="t('huvela.journeys.onboarding.trial.recommend')"
    :loading="commands.recommend.pending"
    :dirty="form.isDirty.value"
  >
    <template #intro>
      {{ review ? t('huvela.journeys.onboarding.trial.recommend_intro', { date: format.date(review.termEnd) }) : '' }}
    </template>
    <UForm
      :id="form.id"
      :ref="form.id"
      :schema="form.schema"
      :state="form.state"
      class="flex flex-col gap-4"
      @submit="onSubmit"
    >
      <UCheckbox
        v-if="review?.performanceEvidence && !review.performanceEvidence.contested"
        :model-value="form.state.citePerformance"
        :label="t('huvela.journeys.onboarding.trial.cite_performance')"
        class="min-h-16"
        @update:model-value="(checked) => { form.state.citePerformance = checked === true; }"
      />
      <p
        v-else-if="review?.performanceEvidence?.contested"
        class="text-sm text-muted"
      >
        {{ t('huvela.journeys.onboarding.trial.performance_contested') }}
      </p>
      <UFormField
        name="outcome"
        :label="t('huvela.journeys.onboarding.trial.outcome')"
        :description="t(`huvela.journeys.onboarding.trial_outcome_help.${form.state.outcome}`)"
        required
      >
        <USelect
          v-model="form.state.outcome"
          class="w-full"
          :items="outcomeItems"
        />
      </UFormField>
      <UFormField
        v-if="form.state.outcome === 'extend'"
        name="extendTo"
        :label="t('huvela.journeys.onboarding.trial.extend_to')"
        :description="t('huvela.journeys.onboarding.trial.extend_to_help')"
        required
      >
        <UInput
          v-model="form.state.extendTo"
          type="date"
          class="w-full"
        />
      </UFormField>
      <UFormField
        name="note"
        :label="t('huvela.journeys.onboarding.trial.note')"
      >
        <UTextarea
          v-model="form.state.note"
          class="w-full"
          :rows="4"
        />
      </UFormField>
      <ImansFormError :message="form.formError.value" />
    </UForm>
  </ImansFormSlideover>
</template>

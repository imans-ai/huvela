<script setup lang="ts">
/**
 * The Reviewing Manager's Conclusion: the summary and the Decided Rating, chosen from the
 * template's Rating Scale with nothing preselected; the suggestion is shown beside it and a
 * justification is asked for when the decision differs from it (or there is none). A
 * development-only template takes the summary alone.
 *
 * @example
 * <ConclusionForm v-model:open="open" :review="review" @saved="refresh" />
 */
import { computed, ref, watch } from 'vue';
import { z } from 'zod';
import { localized } from './form-model';
import { useReviewCommands } from './queries';
import type { ReviewView } from './types';

const props = defineProps<{ review: ReviewView }>();
const emit = defineEmits<{ saved: [] }>();
const open = defineModel<boolean>('open', { default: false });

const { t, locale } = useI18n();
const commands = useReviewCommands(() => props.review.id);

interface ConclusionState {
  summary: string;
  decidedRating: string;
  justification: string;
}

const rated = computed(() => !props.review.template.developmentOnly);
const suggested = computed(() => props.review.computed?.suggested ?? null);
const needsJustification = (state: ConclusionState) => rated.value && state.decidedRating !== '' && state.decidedRating !== suggested.value?.code;

const schema = z.object({
  summary: z.string().trim().min(1).max(5000),
  decidedRating: z.string(),
  justification: z.string().max(5000),
}).refine(value => !rated.value || value.decidedRating !== '', { path: ['decidedRating'], message: 'required' })
  .refine(value => !needsJustification(value) || value.justification.trim() !== '', { path: ['justification'], message: 'required' });

const initial = (): ConclusionState => ({
  summary: props.review.conclusion?.summary ?? '',
  decidedRating: '',
  justification: '',
});
const form = useImansForm(schema, initial());
const potentialRating = ref<string>();
const potentialAnswers = ref<Record<string, number>>({});
const potentialReason = ref('');

watch(open, (opened) => {
  if (opened) {
    form.reset(initial());
    potentialRating.value = undefined;
    potentialAnswers.value = {};
    potentialReason.value = '';
  }
});

const ratingItems = computed(() => [...(props.review.scale ?? [])].reverse().map(label => ({ value: label.code, label: localized(label.name, locale.value) })));
const potentialLabels = computed(() => props.review.potential?.labels.map(label => ({ value: label.code, label: localized(label.name, locale.value) })) ?? []);
const potentialItems = computed(() => potentialLabels.value.map(({ label }, index) => ({ label, value: index + 1 })));

async function onSubmit(): Promise<void> {
  const justification = form.state.justification.trim();
  const section = props.review.potential;
  if (section && (!potentialRating.value || !potentialReason.value.trim() || section.items.some(item => !potentialAnswers.value[item.id]))) {
    form.formError.value = t('huvela.performance.errors.potential_invalid');
    return;
  }
  const saved = await commands.conclude.run({
    summary: form.state.summary.trim(),
    decidedRating: rated.value ? form.state.decidedRating : null,
    justification: justification === '' ? null : justification,
    ...(section && potentialRating.value ? { potential: { rating: potentialRating.value, answers: potentialAnswers.value, justification: potentialReason.value } } : {}),
  }, { expectedVersion: props.review.version });
  if (!saved) {
    form.formError.value = commands.conclude.message ?? null;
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
    :title="t('huvela.performance.conclusion.title')"
    :form-id="form.id"
    :submit-label="t('huvela.performance.conclusion.submit')"
    :loading="commands.conclude.pending"
    :dirty="form.isDirty.value"
  >
    <template #intro>
      {{ t('huvela.performance.conclusion.intro', { name: review.reviewee.displayName }) }}
    </template>
    <UForm
      :id="form.id"
      :ref="form.id"
      :schema="form.schema"
      :state="form.state"
      class="flex flex-col gap-4"
      @submit="onSubmit"
    >
      <UFormField
        name="summary"
        :label="t('huvela.performance.conclusion.summary')"
        :description="t('huvela.performance.conclusion.summary_help')"
        required
      >
        <UTextarea
          v-model="form.state.summary"
          class="w-full"
          :rows="5"
          :maxlength="5000"
          autoresize
        />
      </UFormField>
      <template v-if="rated">
        <p class="text-sm text-muted">
          {{ suggested ? t('huvela.performance.conclusion.suggested', { label: localized(suggested.name, locale) }) : t('huvela.performance.conclusion.no_suggestion') }}
        </p>
        <UFormField
          name="decidedRating"
          :label="t('huvela.performance.conclusion.decided')"
          required
        >
          <USelect
            v-model="form.state.decidedRating"
            class="w-full"
            :items="ratingItems"
            :placeholder="t('huvela.performance.conclusion.choose')"
          />
        </UFormField>
        <UFormField
          v-if="needsJustification(form.state)"
          name="justification"
          :label="t('huvela.performance.conclusion.justification')"
          :description="t('huvela.performance.conclusion.justification_help')"
          required
        >
          <UTextarea
            v-model="form.state.justification"
            class="w-full"
            :rows="4"
            :maxlength="5000"
            autoresize
          />
        </UFormField>
      </template>
      <template v-if="review.potential">
        <h3 class="font-semibold">
          {{ t('huvela.performance.calibration.potential') }}
        </h3>
        <UFormField
          v-for="item in review.potential.items"
          :key="item.id"
          :label="localized(item.text, locale)"
          required
        >
          <USelect
            v-model="potentialAnswers[item.id]"
            :items="potentialItems"
            class="w-full"
          />
        </UFormField>
        <UFormField
          :label="t('huvela.performance.calibration.potential')"
          required
        >
          <USelect
            v-model="potentialRating"
            :items="potentialLabels"
            class="w-full"
          />
        </UFormField>
        <UFormField
          :label="t('huvela.performance.calibration.justification')"
          required
        >
          <UTextarea
            v-model="potentialReason"
            :maxlength="5000"
            class="w-full"
          />
        </UFormField>
      </template>
      <p class="text-xs text-muted">
        {{ t('huvela.performance.conclusion.sensitive') }}
      </p>
      <ImansFormError :message="form.formError.value" />
    </UForm>
  </ImansFormSlideover>
</template>

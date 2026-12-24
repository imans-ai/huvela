<script setup lang="ts">
/**
 * Records the translation review of one locale of an instrument: forward and back translation by
 * two reviewers, on a day. Until a locale has one, the instrument does not exist in it.
 */
import { computed, watch } from 'vue';
import { z } from 'zod';
import type { InstrumentView } from './model';
import { useAssessmentAction } from './queries';

const props = defineProps<{ instrument: InstrumentView }>();
const emit = defineEmits<{ saved: [] }>();
const open = defineModel<boolean>('open', { default: false });

const { t } = useI18n();
const command = useAssessmentAction<{ instrumentId: string; locale: string; reviewers: string[]; reviewedOn: string }, unknown>('POST', 'reviews');

interface ReviewState {
  locale: string;
  first: string;
  second: string;
  reviewedOn: string;
}

const schema = z.object({
  locale: z.string().min(2),
  first: z.string().trim().min(1).max(200),
  second: z.string().trim().min(1).max(200),
  reviewedOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
});
const form = useImansForm(schema, { locale: '', first: '', second: '', reviewedOn: '' } as ReviewState);

const localeItems = computed(() => props.instrument.latest.locales
  .filter(entry => entry.status === 'translated')
  .map(entry => ({ value: entry.locale, label: t(`huvela.assessments.locales.${entry.locale}`) })));

watch(open, (opened) => {
  if (opened) form.reset({ locale: localeItems.value[0]?.value ?? '', first: '', second: '', reviewedOn: '' });
});

async function onSubmit(): Promise<void> {
  const done = await command.run({ instrumentId: props.instrument.id, locale: form.state.locale, reviewers: [form.state.first, form.state.second], reviewedOn: form.state.reviewedOn });
  if (!done) {
    form.formError.value = command.message ?? null;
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
    :title="t('huvela.assessments.review.title')"
    :form-id="form.id"
    :submit-label="t('huvela.assessments.review.submit')"
    :loading="command.pending"
    :dirty="form.isDirty.value"
  >
    <template #intro>
      {{ t('huvela.assessments.review.intro') }}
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
        name="locale"
        :label="t('huvela.assessments.review.locale')"
        required
      >
        <USelect
          v-model="form.state.locale"
          class="w-full"
          :items="localeItems"
        />
      </UFormField>
      <UFormField
        name="first"
        :label="t('huvela.assessments.review.first')"
        required
      >
        <UInput
          v-model="form.state.first"
          class="w-full"
        />
      </UFormField>
      <UFormField
        name="second"
        :label="t('huvela.assessments.review.second')"
        required
      >
        <UInput
          v-model="form.state.second"
          class="w-full"
        />
      </UFormField>
      <UFormField
        name="reviewedOn"
        :label="t('huvela.assessments.review.reviewed_on')"
        required
      >
        <UInput
          v-model="form.state.reviewedOn"
          type="date"
          class="w-full"
        />
      </UFormField>
      <ImansFormError :message="form.formError.value" />
    </UForm>
  </ImansFormSlideover>
</template>

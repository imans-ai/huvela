<script setup lang="ts">
/**
 * Answers one review form. On a phone it shows one section per
 * screen with Previous and Next; from `@3xl` it is the long form with every section. Each rating is
 * a group of full-width choices that show their anchor text, with "not applicable" visible where
 * the item allows it; a comment box opens only when the answer asks for one. The answers are saved
 * on the server as a draft a moment after each change (`Saving / Saved / Not saved`), so the form
 * resumes on another device; sending checks what is missing first and goes to it.
 *
 * @example
 * <ReviewFormRunner :screen="screen" @submitted="refresh" />
 */
import { useDebounceFn } from '@vueuse/core';
import { computed, nextTick, ref, watch } from 'vue';
import { useTimeFormat } from '../../../kernel/time';
import { NOT_APPLICABLE, answersToSend, commentRequired, localized, missingIn, missingItems, progressOf } from './form-model';
import { useFormCommands } from './queries';
import type { AnswerValue, FormItem, FormScreen } from './types';
import ReviewGoals from './ReviewGoals.vue';

const props = defineProps<{ screen: FormScreen }>();
const emit = defineEmits<{ submitted: [] }>();

const { t, locale } = useI18n();
const format = useTimeFormat();
const commands = useFormCommands(() => props.screen.raterId);

const POINT_UI = { fieldset: 'flex flex-col gap-2', item: 'min-h-16 w-full p-3', label: 'font-medium text-highlighted', description: 'text-sm text-muted' };
const SAVE_DELAY_MS = 1500;

const answers = ref<Record<string, AnswerValue>>({ ...(props.screen.draft?.answers ?? props.screen.submitted ?? {}) });
const selectedRecognitionIds = ref([...props.screen.selectedRecognitionIds]);
const recognitionIds = () => props.screen.relation === 'self' ? selectedRecognitionIds.value : undefined;
const visibleRecognitions = computed(() => props.screen.recognitions.filter(item => props.screen.editable || selectedRecognitionIds.value.includes(item.id)));

function toggleRecognition(id: string, checked: boolean | 'indeterminate') {
  selectedRecognitionIds.value = checked === true
    ? [...selectedRecognitionIds.value, id]
    : selectedRecognitionIds.value.filter(selected => selected !== id);
}
const draftVersion = ref(props.screen.draft?.version ?? 0);
const saving = ref<'idle' | 'saving' | 'saved' | 'failed'>('idle');
const current = ref(0);
const missing = ref<string[]>([]);
const sendError = ref<string | null>(null);

const sections = computed(() => props.screen.form.sections);
const progress = computed(() => progressOf(props.screen.form, answers.value));
const text = (value: Parameters<typeof localized>[0]) => localized(value, locale.value);

function choices(item: FormItem) {
  const points = item.points.map(point => ({
    value: point.value,
    label: `${point.value} · ${text(point.label)}`,
    description: point.anchor ? text(point.anchor) : undefined,
  }));
  return item.allowNotApplicable ? [...points, { value: NOT_APPLICABLE, label: t('huvela.performance.form.not_applicable'), description: undefined }] : points;
}

function setAnswer(itemId: string, value: unknown): void {
  answers.value[itemId] = (value === undefined ? null : value) as AnswerValue;
}

/** The chosen point (or `not_applicable`) of a rating, as the choice group reads it. */
function choiceOf(itemId: string): number | string | undefined {
  const value = answers.value[itemId];
  return typeof value === 'number' || typeof value === 'string' ? value : undefined;
}

const showComment = (item: FormItem) => item.comment !== null && (commentRequired(item, answers.value) || typeof answers.value[item.comment.itemId] === 'string');

const save = useDebounceFn(async () => {
  if (!props.screen.editable || props.screen.notice) return;
  saving.value = 'saving';
  const saved = await commands.saveDraft.run({ answers: answersToSend(props.screen.form, answers.value), recognitionIds: recognitionIds(), expectedVersion: draftVersion.value });
  if (!saved) {
    saving.value = 'failed';
    return;
  }
  draftVersion.value = saved.draftVersion;
  saving.value = 'saved';
}, SAVE_DELAY_MS);

watch([answers, selectedRecognitionIds], () => {
  if (props.screen.editable) void save();
}, { deep: true });

async function goTo(index: number): Promise<void> {
  current.value = Math.max(0, Math.min(sections.value.length - 1, index));
  await nextTick();
  document.getElementById(`review-section-${sections.value[current.value]?.id}`)?.focus();
}

async function send(): Promise<void> {
  sendError.value = null;
  const open = missingItems(props.screen.form, answers.value);
  missing.value = open.map(item => item.id);
  if (open.length > 0) {
    const index = sections.value.findIndex(section => section.id === open[0]!.sectionId);
    current.value = Math.max(0, index);
    await nextTick();
    document.getElementById(`review-item-${open[0]!.id}`)?.focus();
    return;
  }
  const sent = await commands.submit.run({ answers: answersToSend(props.screen.form, answers.value), recognitionIds: recognitionIds() });
  if (!sent) {
    sendError.value = commands.submit.message ?? null;
    return;
  }
  if (props.screen.notice) answers.value = {};
  emit('submitted');
}

const errorOf = (item: FormItem) => (missing.value.includes(item.id) ? t('huvela.performance.form.required') : undefined);
const sectionMissing = (index: number) => missingIn(sections.value[index]!, answers.value).length;
</script>

<template>
  <div class="flex flex-col gap-6">
    <ReviewGoals
      v-if="screen.goals"
      :snapshot="screen.goals.snapshot"
    />
    <fieldset
      v-if="visibleRecognitions.length"
      class="flex flex-col gap-2"
    >
      <legend class="font-heading font-semibold text-highlighted">
        {{ t('huvela.performance.form.recognitions') }}
      </legend>
      <UCheckbox
        v-for="item in visibleRecognitions"
        :key="item.id"
        class="min-h-16"
        :model-value="selectedRecognitionIds.includes(item.id)"
        :label="[item.author, format.instant(item.givenAt, { dateStyle: 'medium' })].filter(Boolean).join(' · ')"
        :description="item.excerpt ?? undefined"
        :disabled="!screen.editable"
        @update:model-value="(checked) => toggleRecognition(item.id, checked)"
      />
    </fieldset>
    <div class="flex flex-wrap items-center justify-between gap-3">
      <p class="text-sm text-muted">
        {{ t('huvela.performance.form.progress', { done: progress.done, total: progress.total }) }}
      </p>
      <p
        v-if="screen.editable && !screen.notice"
        class="flex items-center gap-1 text-sm text-muted"
        role="status"
        aria-live="polite"
      >
        <UIcon
          :name="saving === 'failed' ? 'i-lucide-cloud-off' : saving === 'saving' ? 'i-lucide-loader' : 'i-lucide-cloud'"
          class="size-4"
          aria-hidden="true"
        />
        {{ t(`huvela.performance.form.saving.${saving}`) }}
      </p>
    </div>
    <UProgress
      :model-value="progress.done"
      :max="Math.max(1, progress.total)"
      :aria-label="t('huvela.performance.form.progress', { done: progress.done, total: progress.total })"
    />

    <section
      v-for="(section, index) in sections"
      :id="`review-section-${section.id}`"
      :key="section.id"
      tabindex="-1"
      :class="index === current ? 'flex flex-col gap-4 focus-visible:outline-none' : 'hidden flex-col gap-4 @3xl:flex'"
      :aria-labelledby="`review-section-title-${section.id}`"
    >
      <header class="flex flex-col gap-1">
        <p class="text-xs text-muted @3xl:hidden">
          {{ t('huvela.performance.form.section_of', { index: index + 1, count: sections.length }) }}
        </p>
        <h2
          :id="`review-section-title-${section.id}`"
          class="font-heading text-lg font-semibold text-highlighted"
        >
          {{ text(section.title) }}
        </h2>
        <p
          v-if="section.description"
          class="text-sm text-muted"
        >
          {{ text(section.description) }}
        </p>
      </header>

      <div
        v-for="item in section.items"
        :id="`review-item-${item.id}`"
        :key="item.id"
        tabindex="-1"
        class="flex flex-col gap-3 rounded-md border border-default bg-default p-4 focus-visible:ring-2 focus-visible:ring-primary focus-visible:outline-none"
      >
        <UFormField
          v-if="item.kind === 'rating'"
          :name="item.id"
          :error="errorOf(item)"
          :description="text(item.help) || undefined"
        >
          <URadioGroup
            :model-value="choiceOf(item.id)"
            :items="choices(item)"
            :disabled="!screen.editable"
            variant="card"
            orientation="vertical"
            indicator="start"
            :ui="POINT_UI"
            @update:model-value="(value: unknown) => setAnswer(item.id, value)"
          >
            <template #legend>
              <span class="font-heading text-base font-medium text-highlighted">{{ text(item.text) }}</span>
              <span
                v-if="item.competency"
                class="mt-1 block text-sm font-normal text-muted"
              >
                {{ t('huvela.performance.form.expected_level', { level: item.competency.expectedLevel }) }}
              </span>
            </template>
          </URadioGroup>
        </UFormField>
        <UFormField
          v-if="item.kind === 'rating' && item.comment && showComment(item)"
          :name="item.comment.itemId"
          :label="t('huvela.performance.form.comment')"
          :hint="commentRequired(item, answers) ? t('huvela.performance.form.comment_required') : t('huvela.performance.form.optional')"
          :error="missing.includes(item.id) && commentRequired(item, answers) ? t('huvela.performance.form.comment_missing') : undefined"
        >
          <UTextarea
            :model-value="(answers[item.comment.itemId] as string | null) ?? ''"
            :disabled="!screen.editable"
            :rows="3"
            :maxlength="5000"
            autoresize
            class="w-full"
            @update:model-value="(value) => setAnswer(item.comment!.itemId, value)"
          />
        </UFormField>
        <UFormField
          v-if="item.kind === 'comment'"
          :name="item.id"
          :label="text(item.text)"
          :hint="item.required ? undefined : t('huvela.performance.form.optional')"
          :error="errorOf(item)"
        >
          <UTextarea
            :model-value="(answers[item.id] as string | null) ?? ''"
            :disabled="!screen.editable"
            :rows="4"
            :maxlength="5000"
            autoresize
            class="w-full"
            @update:model-value="(value) => setAnswer(item.id, value)"
          />
        </UFormField>
      </div>
      <p
        v-if="missing.length > 0 && sectionMissing(index) > 0"
        class="text-sm text-error"
        role="alert"
      >
        {{ t('huvela.performance.form.section_missing', { count: sectionMissing(index) }) }}
      </p>
    </section>

    <div class="flex flex-col gap-3 @3xl:hidden">
      <div class="grid grid-cols-2 gap-2">
        <UButton
          color="neutral"
          variant="outline"
          icon="i-lucide-chevron-left"
          class="min-h-11 justify-center"
          :label="t('huvela.performance.form.previous')"
          :disabled="current === 0"
          @click="goTo(current - 1)"
        />
        <UButton
          color="neutral"
          variant="outline"
          trailing-icon="i-lucide-chevron-right"
          class="min-h-11 justify-center"
          :label="t('huvela.performance.form.next')"
          :disabled="current >= sections.length - 1"
          @click="goTo(current + 1)"
        />
      </div>
    </div>

    <div
      v-if="screen.editable"
      class="flex flex-col gap-2 @md:flex-row @md:items-center"
    >
      <UButton
        icon="i-lucide-send"
        class="min-h-11 justify-center"
        :loading="commands.submit.pending"
        :label="t('huvela.performance.form.send')"
        @click="send"
      />
      <p
        v-if="missing.length > 0"
        class="text-sm text-error"
        role="alert"
      >
        {{ t('huvela.performance.form.missing', { count: missing.length }) }}
      </p>
    </div>
    <ImansFormError :message="sendError" />
  </div>
</template>

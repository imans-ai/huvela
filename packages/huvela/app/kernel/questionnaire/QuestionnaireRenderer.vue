<script setup lang="ts">
/**
 * Answers a Questionnaire: one group per question (a fieldset with its question as the legend, so
 * a screen reader announces it with the choices), large touch targets that wrap on a phone, and
 * the missing or refused answers marked where they are. It holds the form's answers and emits the
 * body of the answers route; the page sends it.
 *
 * Headings are titles between questions; a question with a condition appears only once the
 * earlier answer it names is given, and its answer is not sent otherwise; a comment becomes
 * required when its scale is answered at or below its point. A Person question searches through
 * `admissionId`'s people search. An attachment question shows the `attachment` slot (`{ item,
 * value, update }`), where the page that can upload a Document places its control; without it the
 * question says files cannot be attached here.
 *
 * @example
 * <QuestionnaireRenderer :definition="admission.definition" :admission-id="admission.id" :pending="submit.pending" :refused="refused" @submit="send" />
 */
import {
  type DefinitionView, type FormAnswer, type FormAnswers, type QuestionView, DEFAULT_TEXT_LENGTH, answersToSend, controlOf, emptyAnswers, isRequiredNow, localized,
  numberStep, pointCards, shownItems, unanswered,
} from './answers';
import PersonAnswer from './PersonAnswer.vue';

const props = withDefaults(defineProps<{
  definition: DefinitionView;
  /** The admission answered, for the people search of Person questions. */
  admissionId?: string;
  pending?: boolean;
  /** Item ids the server refused. */
  refused?: readonly string[];
}>(), {
  admissionId: undefined,
  pending: false,
  refused: () => [],
});

const emit = defineEmits<{
  submit: [answers: Record<string, unknown>];
}>();

defineSlots<{
  attachment?: (props: { item: QuestionView; value: string | null; update: (documentId: string | null) => void }) => unknown;
}>();

const { t, locale } = useI18n();

/** Nuxt UI's group components, resolved explicitly so one `<component>` renders either. */
const URadioGroup = resolveComponent('URadioGroup');
const UCheckboxGroup = resolveComponent('UCheckboxGroup');

const LEGEND = 'mb-3 font-heading text-base font-medium text-highlighted';
const LABEL_UI = { label: 'font-heading text-base font-medium text-highlighted' };
const POINT_UI = { fieldset: 'flex-wrap gap-2', legend: LEGEND, item: 'min-h-11 min-w-11 justify-center p-2' };
const CHOICE_UI = { fieldset: 'flex-col gap-2', legend: LEGEND, item: 'min-h-11 p-3' };
const YES_NO_UI = { fieldset: 'grid grid-cols-2 gap-2', legend: LEGEND, item: 'min-h-11 justify-center p-3' };

const answers = reactive<FormAnswers>(emptyAnswers(props.definition));
const missing = ref<string[]>([]);
const shown = computed(() => shownItems(props.definition, answers));

const text = (value: Parameters<typeof localized>[0]) => localized(value, locale.value);

function errorOf(item: QuestionView): string | undefined {
  if (missing.value.includes(item.id)) return t('huvela.questionnaire.answer.required');
  if (props.refused.includes(item.id)) return t('huvela.questionnaire.answer.refused');
  return undefined;
}

/** "(optional)", "(required for this answer)" for a comment its scale now asks for, or nothing. */
function hintOf(item: QuestionView): string | undefined {
  if (item.type === 'heading' || (item.required ?? true)) return undefined;
  return isRequiredNow(props.definition, item, answers) ? t('huvela.questionnaire.answer.comment_required') : t('huvela.questionnaire.answer.optional');
}

function groupItems(item: QuestionView) {
  const control = controlOf(item);
  if (control === 'points') return pointCards(item, t('huvela.questionnaire.answer.not_applicable'));
  if (control === 'yes_no') return [{ value: 'yes', label: t('huvela.questionnaire.answer.yes') }, { value: 'no', label: t('huvela.questionnaire.answer.no') }];
  return 'options' in item ? item.options.map(option => ({ value: option.id, label: text(option.text) })) : [];
}

function groupUi(item: QuestionView) {
  const control = controlOf(item);
  if (control === 'points') return POINT_UI;
  return control === 'yes_no' ? YES_NO_UI : CHOICE_UI;
}

function scaleEnds(item: QuestionView): { low: string; high: string } | null {
  if (item.type === 'nps') return { low: t('huvela.questionnaire.answer.nps_low'), high: t('huvela.questionnaire.answer.nps_high') };
  if (item.type === 'scale' && (item.scale.minLabel || item.scale.maxLabel)) return { low: text(item.scale.minLabel), high: text(item.scale.maxLabel) };
  return null;
}

function setAnswer(id: string, value: unknown) {
  answers[id] = (value === undefined ? null : value) as FormAnswer;
}

function stringAnswer(id: string): string | null {
  const value = answers[id];
  return typeof value === 'string' && value !== '' ? value : null;
}

function numberAnswer(id: string): number | undefined {
  const value = answers[id];
  return typeof value === 'number' ? value : undefined;
}

function submit() {
  missing.value = unanswered(props.definition, answers);
  if (missing.value.length > 0) {
    nextTick(() => document.getElementById(`question-${missing.value[0]}`)?.focus());
    return;
  }
  emit('submit', answersToSend(props.definition, answers));
}
</script>

<template>
  <form
    class="flex flex-col gap-6"
    novalidate
    @submit.prevent="submit"
  >
    <p
      v-if="definition.description"
      class="text-sm text-muted"
    >
      {{ text(definition.description) }}
    </p>

    <template
      v-for="{ item, number } in shown"
      :key="item.id"
    >
      <div
        v-if="item.type === 'heading'"
        :id="`question-${item.id}`"
        class="flex flex-col gap-1 pt-2"
      >
        <h2 class="font-heading text-lg font-semibold text-highlighted">
          {{ text(item.text) }}
        </h2>
        <p
          v-if="item.help"
          class="text-sm text-muted"
        >
          {{ text(item.help) }}
        </p>
      </div>

      <div
        v-else
        :id="`question-${item.id}`"
        tabindex="-1"
        class="rounded-md border border-default bg-default p-4 focus-visible:ring-2 focus-visible:ring-primary focus-visible:outline-none"
      >
        <UFormField
          v-if="controlOf(item) === 'points' || controlOf(item) === 'choices' || controlOf(item) === 'yes_no'"
          :name="item.id"
          :error="errorOf(item)"
          :description="text(item.help) || undefined"
        >
          <component
            :is="item.type === 'multi_choice' ? UCheckboxGroup : URadioGroup"
            :model-value="answers[item.id] ?? undefined"
            :items="groupItems(item)"
            :orientation="controlOf(item) === 'choices' ? 'vertical' : 'horizontal'"
            variant="card"
            :indicator="controlOf(item) === 'choices' ? undefined : 'hidden'"
            :ui="groupUi(item)"
            @update:model-value="(value: unknown) => setAnswer(item.id, value)"
          >
            <template #legend>
              {{ number }}. {{ text(item.text) }}
              <span
                v-if="hintOf(item)"
                class="ms-1 text-sm font-normal text-muted"
              >
                {{ hintOf(item) }}
              </span>
              <span
                v-if="scaleEnds(item)"
                class="sr-only"
              >
                {{ t('huvela.questionnaire.answer.scale_ends', scaleEnds(item)!) }}
              </span>
            </template>
          </component>
          <div
            v-if="scaleEnds(item)"
            class="mt-2 flex justify-between gap-4 text-xs text-muted"
            aria-hidden="true"
          >
            <span>{{ scaleEnds(item)!.low }}</span>
            <span class="text-end">
              {{ scaleEnds(item)!.high }}
            </span>
          </div>
          <p
            v-if="item.type === 'multi_choice' && item.maxSelections"
            class="mt-2 text-xs text-muted"
          >
            {{ t('huvela.questionnaire.answer.max_selections', { max: item.maxSelections }) }}
          </p>
        </UFormField>

        <UFormField
          v-else
          :name="item.id"
          :error="errorOf(item)"
          :description="text(item.help) || undefined"
          :label="`${number}. ${text(item.text)}`"
          :hint="hintOf(item)"
          :ui="LABEL_UI"
        >
          <UTextarea
            v-if="item.type === 'text'"
            :model-value="answers[item.id] as string"
            :maxlength="item.maxLength ?? DEFAULT_TEXT_LENGTH"
            :rows="4"
            autoresize
            class="w-full"
            @update:model-value="value => setAnswer(item.id, value)"
          />
          <UInput
            v-else-if="item.type === 'date'"
            :model-value="stringAnswer(item.id) ?? ''"
            type="date"
            class="w-full"
            @update:model-value="value => setAnswer(item.id, value === '' ? null : value)"
          />
          <UInputNumber
            v-else-if="item.type === 'number'"
            :model-value="numberAnswer(item.id)"
            :min="item.min"
            :max="item.max"
            :step="numberStep(item)"
            :format-options="{ maximumFractionDigits: item.decimals ?? 0 }"
            class="w-full"
            @update:model-value="value => setAnswer(item.id, value ?? null)"
          />
          <template v-else-if="item.type === 'person'">
            <PersonAnswer
              v-if="admissionId"
              :admission-id="admissionId"
              :item="item.id"
              :model-value="stringAnswer(item.id)"
              @update:model-value="value => setAnswer(item.id, value)"
            />
            <UInput
              v-else
              disabled
              icon="i-lucide-search"
              class="w-full"
              :placeholder="t('huvela.questionnaire.answer.person_placeholder')"
            />
          </template>
          <template v-else-if="item.type === 'attachment'">
            <slot
              name="attachment"
              :item="item"
              :value="stringAnswer(item.id)"
              :update="(documentId: string | null) => setAnswer(item.id, documentId)"
            >
              <p class="text-sm text-muted">
                {{ t('huvela.questionnaire.answer.attachment_unavailable') }}
              </p>
            </slot>
          </template>
        </UFormField>
      </div>
    </template>

    <div class="flex flex-col gap-2 @md:flex-row @md:items-center">
      <UButton
        type="submit"
        size="lg"
        icon="i-lucide-send"
        :loading="pending"
        :label="t('huvela.questionnaire.answer.submit')"
        class="min-h-11 justify-center"
      />
      <p
        v-if="missing.length > 0"
        class="text-sm text-error"
        role="alert"
      >
        {{ t('huvela.questionnaire.answer.missing', { count: missing.length }) }}
      </p>
    </div>
  </form>
</template>

<script setup lang="ts">
/**
 * The Survey editor (`/huvela/climate/surveys/[id]`): kind, name, purpose and
 * languages with the identity mode's fixed promise; the questions from the Question Bank (by
 * Theme), headings that page the survey on a phone and up to three open questions, in an order
 * changed with up and down buttons; the estimated minutes; what keeps it from being published, in
 * words. Saving keeps the working copy; publishing makes it the next revision, which Rounds pin.
 * The Survey's Rounds and pulse Series are listed below, with "New Round".
 */
import { computed, ref, watch } from 'vue';
import { HuvelaRegion } from '../../../kernel/screens';
import { useTimeFormat } from '../../../kernel/time';
import SurveyRounds from './SurveyRounds.vue';
import {
  MAX_OPEN_QUESTIONS, OPEN_QUESTION_LENGTH, SURVEY_LOCALES, type SurveyElement, type SurveyView, availableByTheme, estimatedMinutes, localized, moveElement,
  nextElementId,
} from './model';
import { useBankItems, useClimateCommand, useSurvey } from './queries';

const props = defineProps<{ surveyId: string }>();

const { t, locale } = useI18n();
const format = useTimeFormat();
const toast = useToast();
const confirm = useImansConfirm();
const session = useImansSession();
const canManage = computed(() => session.can('huvela.climate.manage'));
const survey = useSurvey(() => props.surveyId);
const bank = useBankItems();

type Editable = Record<string, string>;
interface WorkingCopy {
  title: Editable;
  purpose: Editable;
  locales: (typeof SURVEY_LOCALES)[number][];
  elements: SurveyElement[];
}
const copy = ref<WorkingCopy>({ title: {}, purpose: {}, locales: [], elements: [] });
const dirty = ref(false);
const formError = ref<string | null>(null);

function reset(view: SurveyView | undefined): void {
  if (!view) return;
  copy.value = {
    title: { ...view.content.title },
    purpose: { ...view.content.purpose },
    locales: [...view.content.locales],
    elements: view.content.elements.map(element => JSON.parse(JSON.stringify(element)) as SurveyElement),
  };
  dirty.value = false;
}
watch(() => survey.data, reset, { immediate: true });

const editable = computed(() => canManage.value && survey.data?.state !== 'archived' && !survey.data?.suggestionBox);
const minutes = computed(() => estimatedMinutes(copy.value.elements));
const openCount = computed(() => copy.value.elements.filter(element => element.kind === 'open').length);
const bankByKey = computed(() => new Map((bank.data ?? []).map(item => [item.key, item])));
const themeLabel = (theme: string) => t(`huvela.climate.surveys.themes.${theme}`);
const localeItems = computed(() => SURVEY_LOCALES.map(value => ({ value, label: t(`huvela.climate.surveys.locales.${value}`) })));

const chosenBankKey = ref<string | undefined>(undefined);
const bankChoices = computed(() => availableByTheme(bank.data ?? [], copy.value.elements).map(group => [
  { type: 'label' as const, value: group.theme, label: group.items[0]?.themeName ? localized(group.items[0].themeName, locale.value) : themeLabel(group.theme) },
  ...group.items.map(item => ({ value: item.key, label: localized(item.text, locale.value) })),
]));

function changed(): void {
  dirty.value = true;
}
function setElements(elements: SurveyElement[]): void {
  copy.value.elements = elements;
  changed();
}
function addBank(): void {
  if (!chosenBankKey.value) return;
  setElements([...copy.value.elements, { kind: 'bank', key: chosenBankKey.value }]);
  chosenBankKey.value = undefined;
}
function addHeading(): void {
  setElements([...copy.value.elements, { kind: 'heading', id: nextElementId(copy.value.elements, 'heading'), text: {} }]);
}
function addOpen(): void {
  setElements([...copy.value.elements, { kind: 'open', id: nextElementId(copy.value.elements, 'open'), text: {} }]);
}
function addStatement(): void {
  setElements([...copy.value.elements, { kind: 'own', id: nextElementId(copy.value.elements, 'statement'), type: 'scale', text: {} }]);
}
function setText(index: number, localeCode: string, value: string): void {
  const element = copy.value.elements[index];
  if (!element || element.kind === 'bank') return;
  const next = [...copy.value.elements];
  next[index] = { ...element, text: { ...element.text, [localeCode]: value } };
  setElements(next);
}
function elementText(element: SurveyElement, localeCode: string): string {
  return element.kind === 'bank' ? '' : element.text[localeCode] ?? '';
}
function bankText(element: SurveyElement): string {
  if (element.kind !== 'bank') return '';
  return localized(bankByKey.value.get(element.key)?.text, locale.value);
}
function bankTheme(element: SurveyElement): string {
  if (element.kind !== 'bank') return '';
  const item = bankByKey.value.get(element.key);
  if (!item) return '';
  return item.themeName ? localized(item.themeName, locale.value) : themeLabel(item.theme);
}
const elementLabel = (element: SurveyElement) => t(`huvela.climate.surveys.elements.${element.kind === 'bank' && bankByKey.value.get(element.key)?.type === 'nps' ? 'enps' : element.kind}`);

const save = useClimateCommand<{ content: unknown }, SurveyView>('PATCH', () => `surveys/${props.surveyId}`);
const publish = useClimateCommand<Record<string, never>, SurveyView>('POST', () => `surveys/${props.surveyId}/publish`);
const archive = useClimateCommand<Record<string, never>, SurveyView>('POST', () => `surveys/${props.surveyId}/archive`);

async function onSave(): Promise<boolean> {
  const view = survey.data;
  if (!view) return false;
  formError.value = null;
  const saved = await save.run({ content: copy.value }, { expectedVersion: view.version });
  if (!saved) {
    formError.value = save.message ?? null;
    return false;
  }
  await survey.refresh();
  toast.add({ title: t('huvela.climate.surveys.saved'), color: 'success' });
  return true;
}

async function onPublish(): Promise<void> {
  if (dirty.value && !(await onSave())) return;
  const view = survey.data;
  if (!view) return;
  const done = await publish.run({}, { expectedVersion: view.version });
  if (!done) {
    formError.value = publish.message ?? null;
    return;
  }
  await survey.refresh();
  toast.add({ title: t('huvela.climate.surveys.published', { number: done.latest?.number ?? 1 }), color: 'success' });
}

async function onArchive(): Promise<void> {
  const view = survey.data;
  if (!view) return;
  const ok = await confirm({
    title: t('huvela.climate.surveys.archive_title', { name: localized(view.content.title, locale.value) }),
    description: t('huvela.climate.surveys.archive_description'),
    confirmLabel: t('huvela.climate.surveys.archive'),
  });
  if (!ok) return;
  const done = await archive.run({}, { expectedVersion: view.version });
  if (!done) toast.add({ title: archive.message ?? '', color: 'error' });
  await survey.refresh();
}

const issueText = (code: string) => t(`huvela.climate.errors.${code}`);
</script>

<template>
  <HuvelaRegion
    :query="survey"
    :not-found="{ icon: 'i-lucide-clipboard-x', title: t('huvela.climate.surveys.not_found.title'), description: t('huvela.climate.surveys.not_found.description'), actionLabel: t('huvela.climate.surveys.back'), actionTo: '/huvela/climate/surveys' }"
  >
    <template #default="{ data: view }">
      <div class="flex flex-col gap-8">
        <div class="flex flex-wrap items-center gap-2">
          <UBadge
            :label="t(`huvela.climate.surveys.kinds.${view.kind}`)"
            color="neutral"
            variant="outline"
          />
          <UBadge
            :label="t(`huvela.climate.surveys.states.${view.state}`)"
            :color="view.state === 'published' ? 'success' : view.state === 'archived' ? 'neutral' : 'warning'"
            variant="subtle"
          />
          <span
            v-if="view.latest"
            class="text-sm text-muted"
          >{{ t('huvela.climate.surveys.latest', { number: view.latest.number, date: format.instant(view.latest.publishedAt) }) }}</span>
          <span class="text-sm text-muted">{{ t('huvela.climate.surveys.minutes', { count: minutes }, minutes) }}</span>
        </div>

        <ImansFormError
          v-if="formError"
          :message="formError"
        />
        <UAlert
          v-if="view.issues.length > 0 && view.state !== 'archived'"
          color="warning"
          variant="subtle"
          icon="i-lucide-list-checks"
          :title="t('huvela.climate.surveys.issues_title')"
        >
          <template #description>
            <ul class="list-disc pl-4">
              <li
                v-for="(issue, index) in view.issues"
                :key="index"
              >
                {{ issueText(issue.code) }}
              </li>
            </ul>
          </template>
        </UAlert>

        <ImansFormSection
          :title="t('huvela.climate.surveys.editor.about')"
          :description="t('huvela.climate.surveys.editor.about_help')"
        >
          <UAlert
            color="info"
            variant="subtle"
            icon="i-lucide-shield-check"
            :title="t(view.kind === 'custom' ? 'huvela.climate.surveys.promise.custom_title' : 'huvela.climate.surveys.promise.anonymous_title')"
            :description="t(view.kind === 'custom' ? 'huvela.climate.surveys.promise.custom' : 'huvela.climate.surveys.promise.anonymous')"
          />
          <UFormField
            name="locales"
            :label="t('huvela.climate.surveys.fields.locales')"
            :description="t('huvela.climate.surveys.editor.locales_help')"
          >
            <UCheckboxGroup
              v-model="copy.locales"
              :items="localeItems"
              orientation="horizontal"
              :disabled="!editable"
              @update:model-value="changed"
            />
          </UFormField>
          <div
            v-for="code in copy.locales"
            :key="code"
            class="flex flex-col gap-3"
          >
            <UFormField
              :name="`title.${code}`"
              :label="t('huvela.climate.surveys.fields.title_in', { language: t(`huvela.climate.surveys.locales.${code}`) })"
              required
            >
              <UInput
                v-model="copy.title[code]"
                class="w-full"
                :maxlength="200"
                :disabled="!editable"
                @update:model-value="changed"
              />
            </UFormField>
            <UFormField
              :name="`purpose.${code}`"
              :label="t('huvela.climate.surveys.fields.purpose_in', { language: t(`huvela.climate.surveys.locales.${code}`) })"
              required
            >
              <UTextarea
                v-model="copy.purpose[code]"
                class="w-full"
                :rows="2"
                :maxlength="2000"
                :disabled="!editable"
                @update:model-value="changed"
              />
            </UFormField>
          </div>
        </ImansFormSection>

        <ImansFormSection
          :title="t('huvela.climate.surveys.editor.questions')"
          :description="t('huvela.climate.surveys.editor.questions_help')"
        >
          <ol class="flex flex-col gap-2">
            <li
              v-for="(element, index) in copy.elements"
              :key="element.kind === 'bank' ? element.key : element.id"
              class="flex flex-col gap-3 rounded-md border border-default p-3 @3xl:flex-row @3xl:items-start @3xl:justify-between"
            >
              <div class="flex min-w-0 flex-1 flex-col gap-2">
                <div class="flex flex-wrap items-center gap-2">
                  <UBadge
                    :label="elementLabel(element)"
                    color="neutral"
                    variant="subtle"
                  />
                  <UBadge
                    v-if="element.kind === 'bank' && bankTheme(element)"
                    :label="bankTheme(element)"
                    color="neutral"
                    variant="outline"
                  />
                </div>
                <p
                  v-if="element.kind === 'bank'"
                  class="text-default"
                >
                  {{ bankText(element) || element.key }}
                </p>
                <template v-else>
                  <UFormField
                    v-for="code in copy.locales"
                    :key="code"
                    :name="`elements.${index}.text.${code}`"
                    :label="t(`huvela.climate.surveys.locales.${code}`)"
                  >
                    <UTextarea
                      v-if="element.kind === 'open'"
                      :model-value="elementText(element, code)"
                      class="w-full"
                      :rows="2"
                      :maxlength="OPEN_QUESTION_LENGTH"
                      :disabled="!editable"
                      @update:model-value="value => setText(index, code, String(value))"
                    />
                    <UInput
                      v-else
                      :model-value="elementText(element, code)"
                      class="w-full"
                      :maxlength="element.kind === 'heading' ? 200 : 1000"
                      :disabled="!editable"
                      @update:model-value="value => setText(index, code, String(value))"
                    />
                  </UFormField>
                </template>
              </div>
              <div
                v-if="editable"
                class="flex gap-1"
              >
                <ImansIconButton
                  icon="i-lucide-arrow-up"
                  :label="t('huvela.climate.surveys.move_up')"
                  :disabled="index === 0"
                  @click="setElements(moveElement(copy.elements, index, -1))"
                />
                <ImansIconButton
                  icon="i-lucide-arrow-down"
                  :label="t('huvela.climate.surveys.move_down')"
                  :disabled="index === copy.elements.length - 1"
                  @click="setElements(moveElement(copy.elements, index, 1))"
                />
                <ImansIconButton
                  icon="i-lucide-trash-2"
                  :label="t('huvela.climate.surveys.remove')"
                  @click="setElements(copy.elements.filter((_, position) => position !== index))"
                />
              </div>
            </li>
          </ol>
          <div
            v-if="editable"
            class="flex flex-col gap-3 @3xl:flex-row @3xl:items-end"
          >
            <UFormField
              name="bank"
              class="flex-1"
              :label="t('huvela.climate.surveys.add_from_bank')"
            >
              <USelectMenu
                v-model="chosenBankKey"
                class="w-full"
                value-key="value"
                :items="bankChoices"
                :placeholder="t('huvela.climate.surveys.choose_question')"
              />
            </UFormField>
            <UButton
              :label="t('huvela.climate.surveys.add')"
              icon="i-lucide-plus"
              color="neutral"
              variant="outline"
              :disabled="!chosenBankKey"
              @click="addBank"
            />
          </div>
          <div
            v-if="editable"
            class="flex flex-wrap gap-2"
          >
            <UButton
              :label="t('huvela.climate.surveys.add_heading')"
              icon="i-lucide-heading"
              color="neutral"
              variant="outline"
              @click="addHeading"
            />
            <UButton
              :label="t('huvela.climate.surveys.add_open', { max: MAX_OPEN_QUESTIONS })"
              icon="i-lucide-message-square-text"
              color="neutral"
              variant="outline"
              :disabled="openCount >= MAX_OPEN_QUESTIONS"
              @click="addOpen"
            />
            <UButton
              :label="t('huvela.climate.surveys.add_statement')"
              icon="i-lucide-list-plus"
              color="neutral"
              variant="outline"
              @click="addStatement"
            />
          </div>
        </ImansFormSection>

        <div
          v-if="editable"
          class="flex flex-wrap justify-end gap-2"
        >
          <UButton
            v-if="view.state !== 'draft'"
            :label="t('huvela.climate.surveys.archive')"
            color="neutral"
            variant="outline"
            :loading="archive.pending"
            @click="onArchive"
          />
          <UButton
            :label="t('huvela.climate.surveys.save')"
            color="neutral"
            variant="outline"
            :disabled="!dirty"
            :loading="save.pending"
            @click="onSave"
          />
          <UButton
            :label="t('huvela.climate.surveys.publish')"
            color="primary"
            :disabled="!dirty && !view.changed"
            :loading="publish.pending"
            @click="onPublish"
          />
        </div>

        <SurveyRounds
          :survey="view"
          :can-manage="canManage"
        />
      </div>
    </template>
  </HuvelaRegion>
</template>

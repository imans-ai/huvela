<script setup lang="ts">
/**
 * Statement Questions for payroll (`/huvela/payroll/questions`): the questions of the people the
 * viewer reaches, open ones by default (`?state=` keeps the choice), each with the person, the
 * statement's period and kind and the text; answer in a slideover, close, or open the run. The
 * Person is told an answer arrived, without its text; they read it on the statement.
 */
import { computed, ref, watch } from 'vue';
import { HuvelaRegion, useHuvelaCommand } from '../../../kernel/screens';
import { useTimeFormat } from '../../../kernel/time';
import ReasonForm from '../runs/ReasonForm.vue';
import { answerUrl, closeQuestionUrl, useStatementQuestions } from './queries';
import { QUESTION_STATES, type QuestionRow, type QuestionState } from './types';

const { t } = useI18n();
const dates = useTimeFormat();
const route = useRoute();
const initial = QUESTION_STATES.find(value => value === route.query.state) ?? 'open';
const state = ref<QuestionState>(initial);
const questions = useStatementQuestions(state);
const answering = ref<QuestionRow | null>(null);
const closing = ref<QuestionRow | null>(null);
const answerOpen = ref(false);
const answer = useHuvelaCommand<{ questionId: string; answer: string }, unknown>('POST', () => answerUrl(answering.value?.id ?? ''));
const close = useHuvelaCommand<{ questionId: string }, unknown>('POST', () => closeQuestionUrl(closing.value?.id ?? ''));
const stateItems = computed(() => QUESTION_STATES.map(value => ({ value, label: t(`huvela.payroll.questions.states.${value}`) })));

watch(state, value => navigateTo({ query: { ...route.query, state: value === 'open' ? undefined : value } }, { replace: true }));

function startAnswer(row: QuestionRow) {
  answering.value = row;
  answerOpen.value = true;
}

async function submitAnswer(text: string): Promise<string | null> {
  const row = answering.value;
  if (!row) return null;
  if (!(await answer.run({ questionId: row.id, answer: text }, { expectedVersion: row.version }))) return answer.message ?? '';
  await questions.refresh();
  return null;
}

async function onClose(row: QuestionRow) {
  closing.value = row;
  if (await close.run({ questionId: row.id }, { expectedVersion: row.version })) await questions.refresh();
}
</script>

<template>
  <section class="flex flex-col gap-4">
    <ImansSectionHeader
      :title="t('huvela.payroll.questions.title')"
      :description="t('huvela.payroll.questions.description')"
    />
    <UFormField
      name="state"
      :label="t('huvela.payroll.questions.state_filter')"
    >
      <USelect
        v-model="state"
        class="w-full @3xl:w-56"
        :items="stateItems"
      />
    </UFormField>
    <ImansFormError :message="close.message ?? ''" />
    <HuvelaRegion
      :query="questions"
      :empty="{ icon: 'i-lucide-message-circle-question', title: t(`huvela.payroll.questions.empty_title.${state}`), description: t('huvela.payroll.questions.empty_description') }"
    >
      <template #default="{ data }">
        <ul class="flex flex-col gap-2">
          <li
            v-for="row in data"
            :key="row.id"
            class="flex flex-col gap-2 rounded-md border border-default p-4"
          >
            <div class="flex flex-wrap items-center gap-2">
              <span class="font-medium text-highlighted">{{ row.personName }}</span>
              <UBadge
                variant="subtle"
                :color="row.state === 'open' ? 'warning' : 'neutral'"
                :label="t(`huvela.payroll.questions.states.${row.state}`)"
              />
            </div>
            <span class="text-sm text-muted">{{ t(`huvela.payroll.statement_kinds.${row.kind}`) }} · {{ row.periodKey }} · {{ t('huvela.payroll.questions.asked_on', { date: dates.instant(row.askedAt) }) }}</span>
            <p>{{ row.text }}</p>
            <div
              v-if="row.answer"
              class="flex flex-col gap-1 border-l-2 border-primary pl-3"
            >
              <span
                v-if="row.answeredAt"
                class="text-sm text-muted"
              >{{ t('huvela.payroll.questions.answered_on', { date: dates.instant(row.answeredAt) }) }}</span>
              <p class="text-sm">
                {{ row.answer }}
              </p>
            </div>
            <div class="flex flex-wrap gap-2">
              <UButton
                v-if="row.state !== 'closed'"
                icon="i-lucide-reply"
                :label="row.state === 'open' ? t('huvela.payroll.questions.answer') : t('huvela.payroll.questions.answer_again')"
                @click="startAnswer(row)"
              />
              <UButton
                v-if="row.state !== 'closed'"
                color="neutral"
                variant="outline"
                :loading="close.pending && closing?.id === row.id"
                :label="t('huvela.payroll.questions.close')"
                @click="onClose(row)"
              />
              <UButton
                color="neutral"
                variant="ghost"
                :to="`/huvela/payroll/runs/${row.runId}?tab=statements`"
                :label="t('huvela.payroll.questions.open_run')"
              />
            </div>
          </li>
        </ul>
      </template>
    </HuvelaRegion>
    <ReasonForm
      v-model:open="answerOpen"
      :title="t('huvela.payroll.questions.answer_title', { name: answering?.personName ?? '' })"
      :intro="answering?.text ?? ''"
      :label="t('huvela.payroll.questions.answer_label')"
      :submit-label="t('huvela.payroll.questions.send')"
      :min-length="3"
      :submit="submitAnswer"
    />
  </section>
</template>

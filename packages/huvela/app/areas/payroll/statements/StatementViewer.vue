<script setup lang="ts">
/**
 * One of my statements: its kind, period and employer, whether it stands or was replaced (with the
 * reason the employer gave), and the processor's document in a viewer. The document is opened
 * through a short-lived Read Link the server logs, asked for again on every open; it can also be
 * opened in a new tab (a phone may not show a PDF inside the page). Below: the questions I asked
 * with their answers, and a form to ask one. A question never changes the statement.
 */
import { computed, reactive, ref } from 'vue';
import { z } from 'zod';
import type { ReadLink } from '../../../kernel/documents';
import { HuvelaRegion, describeFailure, useHuvelaCommand, useScreensFetch } from '../../../kernel/screens';
import { useTimeFormat } from '../../../kernel/time';
import { askUrl, closeMyQuestionUrl, openMyStatementUrl, useMyStatement } from './queries';
import type { MyQuestion } from './types';

const props = defineProps<{ statementId: string }>();
const { t } = useI18n();
const dates = useTimeFormat();
const statement = useMyStatement(() => props.statementId);
const fetcher = useScreensFetch();
const closing = ref<MyQuestion | null>(null);
const ask = useHuvelaCommand<{ statementId: string; text: string }, { id: string }>('POST', askUrl);
const close = useHuvelaCommand<{ questionId: string }, unknown>('POST', () => closeMyQuestionUrl(closing.value?.id ?? ''));
const question = reactive({ text: '' });
const questionSchema = z.object({ text: z.string().trim().min(3, t('huvela.payroll.mine.ask_short')).max(2000) });
const viewer = reactive<{ pending: boolean; url: string | null; message: string | null }>({ pending: false, url: null, message: null });
const replacement = computed(() => statement.data?.related.find(item => item.state === 'published') ?? null);
const replaced = computed(() => statement.data?.related.filter(item => item.state === 'superseded') ?? []);

async function openDocument() {
  viewer.pending = true;
  viewer.message = null;
  try {
    const link = await fetcher(openMyStatementUrl(props.statementId)) as ReadLink;
    viewer.url = link.url;
  }
  catch (error) {
    const failure = describeFailure(error);
    viewer.message = t(failure.i18nKey, { ...failure.params });
  }
  finally {
    viewer.pending = false;
  }
}

async function onAsk() {
  if (await ask.run({ statementId: props.statementId, text: question.text.trim() })) {
    question.text = '';
    await statement.refresh();
  }
}

async function onClose(item: MyQuestion) {
  closing.value = item;
  if (await close.run({ questionId: item.id }, { expectedVersion: item.version })) await statement.refresh();
}
</script>

<template>
  <HuvelaRegion
    :query="statement"
    :not-found="{ title: t('huvela.payroll.mine.not_found') }"
  >
    <template #default="{ data }">
      <div class="flex flex-col gap-6">
        <header class="flex flex-col gap-1">
          <h1 class="text-xl font-semibold text-highlighted">
            {{ t(`huvela.payroll.statement_kinds.${data.kind}`) }} · {{ data.periodKey }}
          </h1>
          <p class="text-sm text-muted">
            {{ data.legalEntityName }}<template v-if="data.publishedAt">
              · {{ t('huvela.payroll.mine.published_on', { date: dates.instant(data.publishedAt) }) }}
            </template>
          </p>
        </header>
        <UAlert
          v-if="data.state === 'superseded'"
          color="warning"
          variant="subtle"
          icon="i-lucide-replace"
          :title="t('huvela.payroll.mine.superseded_title')"
          :description="data.supersedeReason ? t('huvela.payroll.mine.reason', { reason: data.supersedeReason }) : undefined"
        >
          <template
            v-if="replacement"
            #actions
          >
            <UButton
              color="neutral"
              variant="outline"
              :to="`/huvela/me/statements/${replacement.id}`"
              :label="t('huvela.payroll.mine.current_version')"
            />
          </template>
        </UAlert>
        <UAlert
          v-else-if="replaced.length > 0"
          color="info"
          variant="subtle"
          icon="i-lucide-info"
          :title="t('huvela.payroll.mine.replaces_title')"
          :description="data.supersedeReason ? t('huvela.payroll.mine.reason', { reason: data.supersedeReason }) : undefined"
        >
          <template #actions>
            <UButton
              v-for="item in replaced"
              :key="item.id"
              color="neutral"
              variant="outline"
              :to="`/huvela/me/statements/${item.id}`"
              :label="t('huvela.payroll.mine.earlier_version')"
            />
          </template>
        </UAlert>
        <section class="flex flex-col gap-3">
          <div class="flex flex-wrap gap-2">
            <UButton
              icon="i-lucide-file-text"
              :loading="viewer.pending"
              :label="viewer.url ? t('huvela.payroll.mine.reload') : t('huvela.payroll.mine.open')"
              @click="openDocument"
            />
            <UButton
              v-if="viewer.url"
              color="neutral"
              variant="outline"
              icon="i-lucide-external-link"
              :to="viewer.url"
              target="_blank"
              rel="noopener"
              :label="t('huvela.payroll.mine.open_tab')"
            />
          </div>
          <p class="text-sm text-muted">
            {{ t('huvela.payroll.mine.official') }}
          </p>
          <p
            v-if="viewer.message"
            class="text-sm text-error"
            role="alert"
          >
            {{ viewer.message }}
          </p>
          <iframe
            v-if="viewer.url"
            :src="viewer.url"
            :title="t('huvela.payroll.mine.viewer_title', { kind: t(`huvela.payroll.statement_kinds.${data.kind}`), period: data.periodKey })"
            class="h-160 w-full rounded-md border border-default"
          />
        </section>
        <section class="flex flex-col gap-3">
          <h2 class="font-medium text-highlighted">
            {{ t('huvela.payroll.mine.questions_title') }}
          </h2>
          <p
            v-if="data.thread.length === 0"
            class="text-sm text-muted"
          >
            {{ t('huvela.payroll.mine.no_questions') }}
          </p>
          <ul
            v-else
            class="flex flex-col gap-2"
          >
            <li
              v-for="item in data.thread"
              :key="item.id"
              class="flex flex-col gap-2 rounded-md border border-default p-4"
            >
              <span class="text-sm text-muted">{{ dates.instant(item.askedAt) }} · {{ t(`huvela.payroll.questions.states.${item.state}`) }}</span>
              <p>{{ item.text }}</p>
              <div
                v-if="item.answer"
                class="flex flex-col gap-1 border-l-2 border-primary pl-3"
              >
                <span class="text-sm text-muted">{{ item.answeredAt ? t('huvela.payroll.mine.answered_on', { date: dates.instant(item.answeredAt) }) : t('huvela.payroll.mine.answer') }}</span>
                <p>{{ item.answer }}</p>
              </div>
              <div v-if="item.state !== 'closed'">
                <UButton
                  color="neutral"
                  variant="ghost"
                  :loading="close.pending && closing?.id === item.id"
                  :label="t('huvela.payroll.mine.close_question')"
                  @click="onClose(item)"
                />
              </div>
            </li>
          </ul>
          <ImansFormError :message="close.message ?? ''" />
          <UForm
            v-if="data.state === 'published'"
            :schema="questionSchema"
            :state="question"
            class="flex flex-col gap-2"
            @submit="onAsk"
          >
            <UFormField
              name="text"
              :label="t('huvela.payroll.mine.ask_label')"
              :description="t('huvela.payroll.mine.ask_help')"
            >
              <UTextarea
                v-model="question.text"
                class="w-full"
                :rows="3"
                maxlength="2000"
              />
            </UFormField>
            <ImansFormError :message="ask.message ?? ''" />
            <div>
              <UButton
                type="submit"
                icon="i-lucide-message-circle-question"
                :loading="ask.pending"
                :label="t('huvela.payroll.mine.ask')"
              />
            </div>
          </UForm>
        </section>
      </div>
    </template>
  </HuvelaRegion>
</template>

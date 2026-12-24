<script setup lang="ts">
/**
 * The Person's own result (the UX note): the four fixed statements and the instrument's disclaimer
 * above everything, then each factor as a dot on a plain line with its sentence, the Person's own
 * answers, their shares with every view, the Feedback Sessions held and their reflection. The
 * Person may share, revoke, write a reflection and delete the result.
 */
import { computed, ref, watch } from 'vue';
import { HuvelaRegion } from '../../kernel/screens';
import { useTimeFormat } from '../../kernel/time';
import FactorLines from './FactorLines.vue';
import FixedStatements from './FixedStatements.vue';
import ShareForm from './ShareForm.vue';
import { type MyResultView, type ShareView, localized } from './model';
import { useAssessmentAction, useMyResult } from './queries';

const props = defineProps<{ resultId: string }>();
const emit = defineEmits<{ deleted: [] }>();

const { t, locale } = useI18n();
const format = useTimeFormat();
const toast = useToast();
const confirm = useImansConfirm();
const result = useMyResult(() => props.resultId);
const shareOpen = ref(false);
const reflection = ref('');
const reflectionError = ref<string | null>(null);
const revokingId = ref('');
const removeCommand = useAssessmentAction<Record<string, never>, { state: string }>('DELETE', () => `results/${props.resultId}`);
const reflectionCommand = useAssessmentAction<{ text: string }, { version: number }>('PUT', () => `results/${props.resultId}/reflection`);
const revokeCommand = useAssessmentAction<Record<string, never>, { state: string }>('DELETE', () => `shares/${revokingId.value}`);

watch(() => result.data, (data) => {
  reflection.value = data?.reflection?.text ?? '';
}, { immediate: true });

const shareStateColor = (state: ShareView['state']) => (state === 'active' ? 'info' : 'neutral');
const activeShares = computed(() => (result.data?.shares ?? []).filter(item => item.state === 'active'));

async function onRevoke(item: ShareView): Promise<void> {
  const ok = await confirm({
    title: t('huvela.assessments.result.revoke_title', { name: item.recipientName }),
    description: t('huvela.assessments.result.revoke_description'),
    confirmLabel: t('huvela.assessments.result.revoke'),
    destructive: true,
  });
  if (!ok) return;
  revokingId.value = item.id;
  const done = await revokeCommand.run({}, { expectedVersion: item.version });
  if (done) await result.refresh();
  else toast.add({ title: revokeCommand.message ?? '', color: 'error' });
}

async function onSaveReflection(data: MyResultView): Promise<void> {
  reflectionError.value = null;
  const saved = await reflectionCommand.run({ text: reflection.value }, { expectedVersion: data.reflection?.version ?? 0 });
  if (!saved) {
    reflectionError.value = reflectionCommand.message ?? null;
    return;
  }
  toast.add({ title: t('huvela.assessments.result.reflection_saved'), color: 'success' });
  await result.refresh();
}

async function onDelete(data: MyResultView): Promise<void> {
  const ok = await confirm({
    title: t('huvela.assessments.result.delete_title', { name: localized(data.name, locale.value, data.locale) }),
    description: t('huvela.assessments.result.delete_description'),
    confirmLabel: t('huvela.assessments.result.delete'),
    destructive: true,
  });
  if (!ok) return;
  const done = await removeCommand.run({}, { expectedVersion: data.version });
  if (!done) {
    toast.add({ title: removeCommand.message ?? '', color: 'error' });
    return;
  }
  await result.refresh();
  emit('deleted');
}
</script>

<template>
  <HuvelaRegion :query="result">
    <template #default="{ data }">
      <div class="flex flex-col gap-6">
        <ImansSectionHeader
          :title="localized(data.name, locale, data.locale)"
          :description="t('huvela.assessments.result.completed_on', { date: format.date(data.completedOn) })"
          :level="2"
        >
          <template #actions>
            <UBadge
              v-if="data.old"
              :label="t('huvela.assessments.result.old')"
              color="neutral"
              variant="subtle"
            />
          </template>
        </ImansSectionHeader>

        <template v-if="data.state === 'deleted'">
          <p class="text-sm text-muted">
            {{ t('huvela.assessments.result.deleted') }}
          </p>
        </template>
        <template v-else>
          <FixedStatements
            :facts="data"
            :fallback-locale="data.locale"
          />
          <p
            v-if="data.state === 'awaiting_feedback'"
            class="text-sm"
          >
            {{ t('huvela.assessments.result.awaiting_feedback') }}
          </p>
          <FactorLines
            v-else-if="data.origin === 'computed'"
            :factors="data.factors"
            :fallback-locale="data.locale"
          />
          <section
            v-else
            class="flex flex-col gap-2"
          >
            <ImansSectionHeader
              :title="t('huvela.assessments.result.summary')"
              :level="3"
            />
            <p class="whitespace-pre-line">
              {{ data.summary }}
            </p>
            <p
              v-if="data.reportDocumentId"
              class="text-sm text-muted"
            >
              {{ t('huvela.assessments.result.report_kept') }}
            </p>
          </section>

          <details
            v-if="data.answers.length > 0"
            class="rounded-md border border-default p-4"
          >
            <summary class="cursor-pointer font-medium">
              {{ t('huvela.assessments.result.my_answers', { count: data.answers.length }, data.answers.length) }}
            </summary>
            <ol
              class="mt-3 flex flex-col divide-y divide-default"
              :lang="data.locale ?? undefined"
            >
              <li
                v-for="answer in data.answers"
                :key="answer.id"
                class="flex flex-col gap-1 py-2 @3xl:flex-row @3xl:justify-between"
              >
                <span>{{ answer.text }}</span>
                <span class="text-sm text-muted">{{ answer.answer ?? '—' }}</span>
              </li>
            </ol>
          </details>

          <section
            v-if="data.feedbackSessions.length > 0"
            class="flex flex-col gap-2"
          >
            <ImansSectionHeader
              :title="t('huvela.assessments.result.sessions')"
              :level="3"
            />
            <ul class="flex flex-col gap-1 text-sm">
              <li
                v-for="session in data.feedbackSessions"
                :key="`${session.heldOn}-${session.mode}`"
              >
                {{ t('huvela.assessments.result.session_line', { date: format.date(session.heldOn), mode: t(`huvela.assessments.modes.${session.mode}`) }) }}
              </li>
            </ul>
          </section>

          <section class="flex flex-col gap-3">
            <ImansSectionHeader
              :title="t('huvela.assessments.result.shares')"
              :description="t('huvela.assessments.result.shares_help')"
              :level="3"
            >
              <template #actions>
                <UButton
                  v-if="data.state === 'available' && !data.old"
                  :label="t('huvela.assessments.result.share')"
                  icon="i-lucide-share-2"
                  color="neutral"
                  variant="outline"
                  @click="shareOpen = true"
                />
              </template>
            </ImansSectionHeader>
            <p
              v-if="data.shares.length === 0"
              class="text-sm text-muted"
            >
              {{ t('huvela.assessments.result.no_shares') }}
            </p>
            <ul
              v-else
              class="flex flex-col gap-2"
            >
              <li
                v-for="item in data.shares"
                :key="item.id"
                class="flex min-h-16 flex-col gap-2 rounded-md border border-default p-3 @3xl:flex-row @3xl:items-center @3xl:justify-between"
              >
                <div class="flex flex-col gap-1">
                  <span class="font-medium">{{ item.toManager ? t('huvela.assessments.result.share_manager', { name: item.recipientName }) : item.recipientName }}</span>
                  <span class="text-sm text-muted">{{ t('huvela.assessments.result.share_until', { date: format.date(item.expiresOn) }) }}</span>
                  <span class="text-sm text-muted">
                    {{ item.views.length === 0 ? t('huvela.assessments.result.not_viewed') : t('huvela.assessments.result.viewed', { count: item.views.length, last: format.instant(item.views[item.views.length - 1]!) }, item.views.length) }}
                  </span>
                </div>
                <div class="flex items-center gap-2">
                  <UBadge
                    :label="t(`huvela.assessments.share_states.${item.state}`)"
                    :color="shareStateColor(item.state)"
                    variant="subtle"
                  />
                  <UButton
                    v-if="item.state === 'active'"
                    :label="t('huvela.assessments.result.revoke')"
                    color="neutral"
                    variant="ghost"
                    @click="onRevoke(item)"
                  />
                </div>
              </li>
            </ul>
            <p
              v-if="activeShares.length > 0"
              class="text-sm text-muted"
            >
              {{ t('huvela.assessments.result.shares_end') }}
            </p>
          </section>

          <section class="flex flex-col gap-3">
            <ImansSectionHeader
              :title="t('huvela.assessments.result.reflection')"
              :description="t('huvela.assessments.result.reflection_help')"
              :level="3"
            />
            <UTextarea
              v-model="reflection"
              :aria-label="t('huvela.assessments.result.reflection')"
              :rows="4"
              :maxlength="5000"
              class="w-full"
            />
            <ImansFormError :message="reflectionError" />
            <div>
              <UButton
                :label="t('huvela.assessments.result.save_reflection')"
                color="neutral"
                variant="outline"
                :loading="reflectionCommand.pending"
                :disabled="reflection.trim() === ''"
                @click="onSaveReflection(data)"
              />
            </div>
          </section>

          <section class="flex flex-col gap-3 border-t border-default pt-4">
            <p class="text-sm text-muted">
              {{ t('huvela.assessments.result.delete_help') }}
            </p>
            <div>
              <UButton
                :label="t('huvela.assessments.result.delete')"
                icon="i-lucide-trash-2"
                color="error"
                variant="outline"
                :loading="removeCommand.pending"
                @click="onDelete(data)"
              />
            </div>
          </section>
          <ShareForm
            v-model:open="shareOpen"
            :result-id="data.id"
            @shared="result.refresh()"
          />
        </template>
      </div>
    </template>
  </HuvelaRegion>
</template>

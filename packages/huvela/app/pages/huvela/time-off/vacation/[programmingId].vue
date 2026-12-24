<script setup lang="ts">
/**
 * One vacation programming (`/huvela/time-off/vacation/[programmingId]`): its periods with the pay-by
 * date and the late days, the Country Pack's checks with their levels and the exceptions decided,
 * the worker's Acceptance and the notice's acknowledgement, and HR's actions: confirm (asking the
 * worker's Acceptance when the review names their choices), issue the notice, cancel before it
 * starts. The dataset versions the review read are shown as secondary information.
 */
import { computed, ref } from 'vue';
import { z } from 'zod';
import { ChecksList, type ProgrammingResult, STATE_COLOR, packKey, useProgrammingDetail } from '../../../../areas/time-off';
import { HuvelaRegion, useHuvelaCommand } from '../../../../kernel/screens';
import { useTimeFormat } from '../../../../kernel/time';

definePageMeta({
  layout: 'shell',
  section: 'administration',
  breadcrumb: [
    { labelKey: 'huvela.nav.sections.administration' },
    { labelKey: 'huvela.time_off.nav.vacation', to: '/huvela/time-off/vacation' },
    { labelKey: 'huvela.time_off_programming.detail.breadcrumb' },
  ],
  permission: 'huvela.time_off.view',
});

const { t } = useI18n();
const route = useRoute();
const toast = useToast();
const format = useTimeFormat();
const session = useImansSession();
const id = computed(() => String(route.params.programmingId ?? ''));
const detail = useProgrammingDetail(id, 'hr');
const canProgram = computed(() => session.can('huvela.time_off.program'));
const canOverride = computed(() => session.can('huvela.time_off.override'));

const base = computed(() => `/api/huvela/ui/time-off/vacation/programmings/${id.value}`);
const confirm = useHuvelaCommand<{ exceptions: { code: string; periodIndex: number | null; reason: string }[] }, ProgrammingResult>('POST', () => `${base.value}/confirm`);
const notice = useHuvelaCommand<Record<string, never>, ProgrammingResult>('POST', () => `${base.value}/notice`);
const cancel = useHuvelaCommand<{ reason: string }, ProgrammingResult>('POST', () => `${base.value}/cancel`);
const reasons = ref<Record<string, string>>({});
const cancelOpen = ref(false);

interface CancelState {
  reason: string;
}
const cancelSchema = z.object({ reason: z.string().trim().min(1).max(500) });
const cancelForm = useImansForm(cancelSchema, { reason: '' } as CancelState);

function openCancel() {
  cancelForm.reset({ reason: '' });
  cancelOpen.value = true;
}

const key = (code: string, periodIndex: number | null) => `${code}:${periodIndex ?? 'all'}`;

/** The exceptions and open reviews of the programming that no decision covers yet. */
const undecided = computed(() => {
  const data = detail.data;
  if (!data) return [];
  return data.issues
    .filter(issue => issue.level === 'exception' || issue.level === 'needs_review')
    .filter(issue => !data.exceptions.some(item => item.code === issue.code && item.periodIndex === issue.periodIndex));
});

async function done(result: ProgrammingResult | undefined, message: string | undefined, copy: string) {
  toast.add(result ? { title: t(copy), color: 'success', icon: 'i-lucide-check' } : { title: message ?? '', color: 'error', icon: 'i-lucide-circle-alert' });
  if (result) await detail.refresh();
}

async function onConfirm() {
  const data = detail.data;
  if (!data) return;
  const exceptions = undecided.value
    .map(issue => ({ code: issue.code, periodIndex: issue.periodIndex, reason: reasons.value[key(issue.code, issue.periodIndex)] ?? '' }));
  await done(await confirm.run({ exceptions }, { expectedVersion: data.version }), confirm.message, 'huvela.time_off_programming.detail.confirmed');
}

async function onNotice() {
  if (!detail.data) return;
  await done(await notice.run({}, { expectedVersion: detail.data.version }), notice.message, 'huvela.time_off_programming.detail.notice_issued');
}

async function onCancel() {
  const data = detail.data;
  if (!data) return;
  cancelForm.formError.value = null;
  const result = await cancel.run({ reason: cancelForm.state.reason.trim() }, { expectedVersion: data.version });
  if (!result) {
    cancelForm.formError.value = cancel.message ?? null;
    return;
  }
  cancelForm.markSaved();
  cancelOpen.value = false;
  await done(result, cancel.message, 'huvela.time_off_programming.detail.cancelled');
}
</script>

<template>
  <ImansPage
    id="huvela-time-off-vacation-programming"
    width="medium"
  >
    <HuvelaRegion :query="detail">
      <template #default="{ data }">
        <div class="flex flex-col gap-6">
          <ImansPageIntro
            icon="i-lucide-sun"
            :title="data.personName ?? t('huvela.time_off_programming.unknown_person')"
            :description="t(`huvela.time_off_programming.doors.${data.door}`)"
          />
          <div class="flex flex-wrap items-center gap-2">
            <UBadge
              :label="t(`huvela.time_off_programming.states.${data.state}`)"
              :color="STATE_COLOR[data.state]"
              variant="subtle"
            />
            <UBadge
              v-if="data.thirteenthAdvance"
              :label="t('huvela.time_off_programming.detail.thirteenth')"
              color="info"
              variant="subtle"
            />
          </div>

          <section class="flex flex-col gap-2">
            <ImansSectionHeader
              :title="t('huvela.time_off_programming.form.periods')"
              :heading-level="2"
            />
            <ul class="flex flex-col gap-2">
              <li
                v-for="period in data.periods"
                :key="period.sequence"
                class="flex flex-col"
              >
                <span class="font-medium">{{ format.date(period.startsOn) }} – {{ format.date(period.endsOn) }}</span>
                <span class="text-sm text-muted">{{ t('huvela.time_off_programming.form.period_summary', { number: period.sequence, days: period.days, payBy: format.date(period.payBy) }, period.days) }}</span>
                <span
                  v-if="period.lateDays > 0"
                  class="text-sm text-error"
                >{{ t('huvela.time_off_programming.form.late_days', { days: period.lateDays }, period.lateDays) }}</span>
              </li>
            </ul>
            <p
              v-if="data.soldDays > 0"
              class="text-muted"
            >
              {{ t('huvela.time_off_programming.list.sold', { days: data.soldDays }, data.soldDays) }}
            </p>
          </section>

          <section class="flex flex-col gap-2">
            <ImansSectionHeader
              :title="t('huvela.time_off_programming.checks.title')"
              :heading-level="2"
            />
            <ChecksList
              :issues="data.issues"
              :regime-code="data.regimeCode"
            />
            <ul
              v-if="data.exceptions.length > 0"
              class="flex flex-col gap-1"
            >
              <li
                v-for="(item, index) in data.exceptions"
                :key="index"
                class="text-sm"
              >
                {{ t('huvela.time_off_programming.detail.exception_decided', { reason: item.reason, date: format.instant(item.decidedAt) }) }}
              </li>
            </ul>
          </section>

          <section class="flex flex-col gap-2">
            <ImansSectionHeader
              :title="t('huvela.time_off_programming.detail.paperwork')"
              :heading-level="2"
            />
            <p v-if="data.choicesAcceptance">
              {{ t(`huvela.time_off_programming.detail.choices.${data.choicesAcceptance.state}`) }}
            </p>
            <p v-if="data.noticeAcknowledgement">
              {{ t(`huvela.time_off_programming.detail.notice.${data.noticeAcknowledgement.state}`) }}
            </p>
            <p
              v-else-if="data.state === 'confirmed'"
              class="text-warning"
            >
              {{ t('huvela.time_off_programming.detail.notice.missing') }}
            </p>
            <p class="text-sm text-muted">
              {{ data.pins.map((pin) => `${pin.key} ${pin.version} (${pin.release})`).join(' · ') }}
            </p>
          </section>

          <section
            v-if="canProgram"
            class="flex flex-col gap-3"
          >
            <template v-if="data.state === 'awaiting_programming' || data.state === 'awaiting_acceptance'">
              <template v-if="canOverride">
                <UFormField
                  v-for="issue in undecided"
                  :key="key(issue.code, issue.periodIndex)"
                  :label="t('huvela.time_off_programming.form.exception_reason', { check: t(packKey(data.regimeCode, `checks.${issue.code}`), issue.params) })"
                >
                  <UTextarea
                    v-model="reasons[key(issue.code, issue.periodIndex)]"
                    class="w-full"
                    :rows="2"
                  />
                </UFormField>
              </template>
              <div>
                <UButton
                  :label="t('huvela.time_off_programming.actions.confirm')"
                  icon="i-lucide-check"
                  color="primary"
                  :loading="confirm.pending"
                  @click="onConfirm"
                />
              </div>
            </template>
            <div v-if="data.state === 'confirmed' && !data.noticeDocumentId">
              <UButton
                :label="t('huvela.time_off_programming.actions.issue_notice')"
                icon="i-lucide-file-text"
                color="primary"
                :loading="notice.pending"
                @click="onNotice"
              />
            </div>
            <div v-if="!['rejected', 'withdrawn', 'cancelled'].includes(data.state)">
              <UButton
                :label="t('huvela.time_off_programming.actions.cancel')"
                icon="i-lucide-x"
                color="error"
                variant="outline"
                @click="openCancel"
              />
            </div>
          </section>
        </div>
        <ImansFormSlideover
          v-model:open="cancelOpen"
          :title="t('huvela.time_off_programming.detail.cancel_title')"
          :form-id="cancelForm.id"
          :submit-label="t('huvela.time_off_programming.actions.cancel')"
          :loading="cancel.pending"
          :dirty="cancelForm.isDirty.value"
        >
          <UForm
            :id="cancelForm.id"
            :ref="cancelForm.id"
            :schema="cancelForm.schema"
            :state="cancelForm.state"
            class="flex flex-col gap-4"
            @submit="onCancel"
          >
            <UFormField
              name="reason"
              :label="t('huvela.time_off_programming.detail.cancel_reason')"
              required
            >
              <UTextarea
                v-model="cancelForm.state.reason"
                class="w-full"
                :rows="3"
              />
            </UFormField>
            <ImansFormError :message="cancelForm.formError.value" />
          </UForm>
        </ImansFormSlideover>
      </template>
    </HuvelaRegion>
  </ImansPage>
</template>

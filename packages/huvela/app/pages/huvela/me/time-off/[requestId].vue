<script setup lang="ts">
/**
 * One request (`/huvela/me/time-off/[requestId]`): its periods with their counted quantity, its
 * state (an approved one says scheduled, in progress or taken), the approval trail with the
 * approvers' comments, who else is away meanwhile, and what the viewer may do: change and send
 * again a draft or a returned request, withdraw it, or cancel an approved one that has not started
 * (with a reason). A rejected request is final. The worker, their manager and HR read it through
 * their own lens.
 */
import { computed, ref } from 'vue';
import { z } from 'zod';
import {
  CoveragePanel, RequestForm, type RequestResult, quantityText, stateColor, typeName, useCancelRequest, useMyTimeOff, useTimeOffRequest, useWithdrawRequest,
} from '../../../../areas/time-off';
import { HuvelaRegion } from '../../../../kernel/screens';
import { useTimeFormat } from '../../../../kernel/time';

definePageMeta({
  layout: 'shell',
  breadcrumb: [
    { labelKey: 'huvela.nav.sections.me', to: '/huvela/me' },
    { labelKey: 'huvela.time_off.nav.my_time_off', to: '/huvela/me/time-off' },
    { labelKey: 'huvela.time_off.nav.request' },
  ],
  permission: 'huvela.self.use',
});

const { t, locale } = useI18n();
const route = useRoute();
const format = useTimeFormat();
const toast = useToast();
const confirm = useImansConfirm();
const requestId = computed(() => String(route.params.requestId ?? ''));
const request = useTimeOffRequest(requestId);
const mine = useMyTimeOff();
const withdraw = useWithdrawRequest(requestId);
const cancel = useCancelRequest(requestId);
const editOpen = ref(false);
const cancelOpen = ref(false);

const types = computed(() => mine.data?.relationships.find(item => item.relationshipId === request.data?.relationshipId)?.types ?? []);
const q = (quantity: string) => quantityText((key, named, plural) => t(key, named, plural), quantity, request.data?.unit ?? null);
const stateKey = computed(() => (request.data?.phase ? `huvela.time_off_requests.phases.${request.data.phase}` : `huvela.time_off_requests.states.${request.data?.state ?? 'draft'}`));

async function onWithdraw() {
  const data = request.data;
  if (!data) return;
  const yes = await confirm({
    title: t('huvela.time_off_requests.withdraw.title'),
    description: t('huvela.time_off_requests.withdraw.description'),
    confirmLabel: t('huvela.time_off_requests.withdraw.confirm'),
    destructive: true,
  });
  if (!yes) return;
  const done = await withdraw.run({}, { expectedVersion: data.version });
  if (!done) {
    toast.add({ title: withdraw.message ?? t('huvela.errors.internal'), color: 'error', icon: 'i-lucide-circle-alert' });
    return;
  }
  toast.add({ title: t('huvela.time_off_requests.toasts.withdrawn'), color: 'success', icon: 'i-lucide-check' });
  await request.refresh();
}

interface CancelState {
  reason: string;
}
const cancelSchema = z.object({ reason: z.string().trim().min(1).max(500) });
const cancelForm = useImansForm(cancelSchema, { reason: '' } as CancelState);

function openCancel() {
  cancelForm.reset({ reason: '' });
  cancelOpen.value = true;
}

async function onCancel() {
  const data = request.data;
  if (!data) return;
  cancelForm.formError.value = null;
  const done = await cancel.run({ reason: cancelForm.state.reason }, { expectedVersion: data.version });
  if (!done) {
    cancelForm.formError.value = cancel.message ?? null;
    return;
  }
  cancelForm.markSaved();
  cancelOpen.value = false;
  toast.add({ title: t('huvela.time_off_requests.toasts.cancelled'), color: 'success', icon: 'i-lucide-check' });
  await request.refresh();
}

async function edited(result: RequestResult) {
  toast.add({ title: t(result.state === 'draft' || result.state === 'returned' ? 'huvela.time_off_requests.toasts.draft_saved' : 'huvela.time_off_requests.toasts.sent'), color: 'success', icon: 'i-lucide-check' });
  await request.refresh();
}

function periodText(period: { startsOn: string; endsOn: string; dayPart: string; startTime: string | null; endTime: string | null }): string {
  if (period.dayPart === 'interval' && period.startTime && period.endTime) {
    return t('huvela.time_off_requests.list.interval', { date: format.date(period.startsOn), from: period.startTime.slice(0, 5), to: period.endTime.slice(0, 5) });
  }
  if (period.dayPart !== 'full') return t(`huvela.time_off_requests.day_parts_on.${period.dayPart}`, { date: format.date(period.startsOn) });
  return t('huvela.time_off_requests.list.dates', { from: format.date(period.startsOn), to: format.date(period.endsOn) });
}
</script>

<template>
  <ImansPage
    id="huvela-me-time-off-request"
    width="medium"
  >
    <HuvelaRegion
      :query="request"
      :not-found="{ title: t('huvela.time_off_requests.detail.not_found.title'), description: t('huvela.time_off_requests.detail.not_found.description') }"
    >
      <template #default="{ data }">
        <div class="flex flex-col gap-6">
          <section class="flex flex-col gap-2">
            <div class="flex flex-wrap items-center gap-2">
              <h2 class="font-heading text-xl font-semibold text-highlighted">
                {{ data.type ? typeName(data.type, locale, key => t(key)) : t(data.kind === 'notice' ? 'huvela.time_off_requests.kinds.notice' : 'huvela.time_off_requests.kinds.request') }}
              </h2>
              <UBadge
                :label="t(stateKey)"
                :color="stateColor(data.state)"
                variant="subtle"
              />
            </div>
            <p
              v-if="data.personName && data.viewerIs !== 'self'"
              class="text-sm text-muted"
            >
              {{ data.personName }}
            </p>
            <p class="text-sm text-muted">
              {{ t('huvela.time_off_requests.detail.number', { number: data.number }) }}
            </p>
            <p
              v-if="data.requestedBy !== 'self'"
              class="text-sm text-muted"
            >
              {{ t(`huvela.time_off_requests.detail.requested_by.${data.requestedBy}`) }}
            </p>
          </section>

          <section class="flex flex-col gap-2">
            <ImansSectionHeader :title="t('huvela.time_off_requests.detail.periods')" />
            <ul
              role="list"
              class="flex flex-col gap-2"
            >
              <li
                v-for="period in data.periods"
                :key="`${period.startsOn}-${period.dayPart}`"
                class="flex min-h-12 items-center justify-between gap-3 rounded-md border border-default bg-default px-4 py-2"
              >
                <span>{{ periodText(period) }}</span>
                <span class="text-sm text-muted">{{ q(period.quantity) }}</span>
              </li>
            </ul>
            <p class="text-sm text-default">
              {{ t('huvela.time_off_requests.detail.total', { quantity: q(data.quantity) }) }}
            </p>
            <p
              v-if="data.quantityAssumed"
              class="text-sm text-muted"
            >
              {{ t('huvela.time_off_requests.preview.assumed') }}
            </p>
            <p
              v-if="data.note"
              class="text-sm text-default"
            >
              {{ t('huvela.time_off_requests.detail.note', { note: data.note }) }}
            </p>
            <p
              v-if="data.endReason"
              class="text-sm text-muted"
            >
              {{ data.endReason.startsWith('huvela.') ? t(data.endReason) : t('huvela.time_off_requests.detail.end_reason', { reason: data.endReason }) }}
            </p>
          </section>

          <section
            v-if="data.trail && data.trail.decisions.length > 0"
            class="flex flex-col gap-2"
          >
            <ImansSectionHeader :title="t('huvela.time_off_requests.detail.trail')" />
            <ul
              role="list"
              class="flex flex-col gap-2 text-sm"
            >
              <li
                v-for="decision in data.trail.decisions"
                :key="decision.id"
                class="rounded-md border border-default p-3"
              >
                <p class="font-medium text-highlighted">
                  {{ t(`huvela.time_off_requests.outcomes.${decision.outcome}`, { name: decision.actor.name ?? t('huvela.time_off_requests.detail.someone') }) }}
                </p>
                <p class="text-muted">
                  {{ format.instant(decision.decidedAt) }}
                </p>
                <p
                  v-if="decision.comment"
                  class="mt-1"
                >
                  {{ decision.comment }}
                </p>
              </li>
            </ul>
          </section>

          <CoveragePanel
            v-if="data.state === 'draft' || data.state === 'pending' || data.state === 'returned' || data.phase === 'scheduled'"
            :entries="data.coverage"
          />

          <div class="flex flex-col gap-3 @3xl:flex-row">
            <UButton
              v-if="data.actions.edit && types.length > 0"
              :label="t(data.state === 'returned' ? 'huvela.time_off_requests.detail.change_and_send' : 'huvela.time_off_requests.detail.edit')"
              icon="i-lucide-pencil"
              color="primary"
              class="justify-center"
              @click="editOpen = true"
            />
            <UButton
              v-if="data.actions.withdraw"
              :label="t('huvela.time_off_requests.detail.withdraw')"
              icon="i-lucide-undo-2"
              color="neutral"
              variant="outline"
              class="justify-center"
              :loading="withdraw.pending"
              @click="onWithdraw"
            />
            <UButton
              v-if="data.actions.cancel"
              :label="t('huvela.time_off_requests.detail.cancel')"
              icon="i-lucide-calendar-x"
              color="error"
              variant="outline"
              class="justify-center"
              @click="openCancel"
            />
          </div>
        </div>

        <RequestForm
          v-if="types.length > 0"
          v-model:open="editOpen"
          :types="types"
          :relationship-id="data.relationshipId"
          :today="mine.data?.today ?? data.from"
          :editing="data"
          @saved="edited"
        />
        <ImansFormSlideover
          v-model:open="cancelOpen"
          :title="t('huvela.time_off_requests.cancel.title')"
          :form-id="cancelForm.id"
          :submit-label="t('huvela.time_off_requests.cancel.confirm')"
          :loading="cancel.pending"
          :dirty="cancelForm.isDirty.value"
        >
          <template #intro>
            {{ t('huvela.time_off_requests.cancel.intro') }}
          </template>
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
              :label="t('huvela.time_off_requests.cancel.reason')"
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

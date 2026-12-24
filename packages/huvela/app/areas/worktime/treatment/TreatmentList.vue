<script setup lang="ts">
/**
 * Treatment Requests, Declared Time and Contests as large rows (phone first, one column), each
 * with its state, what was asked, who asked when it was someone else, the reason and the recorded
 * decision or answer, and the actions of the lens: the worker withdraws what still waits and
 * contests a treatment someone else applied; the manager approves, rejects or returns; a time
 * specialist answers a Contest. Every decision goes through the approvals kernel, which refuses
 * anyone who is not the step's approver. A rejection, a return and an answer need a written comment.
 */
import { computed, ref } from 'vue';
import { wallTimeOf } from '../arrangements/types';
import { type ContestOutcome, type Decision, useAnswerContest, useDecideTreatment, useWithdrawContest, useWithdrawDeclaredTime, useWithdrawTreatment } from './queries';
import { type TreatmentLists, type TreatmentRequestView, dayLabel, stateColor } from './types';

const props = defineProps<{ lists: TreatmentLists; lens: 'self' | 'team' | 'time' }>();
const emit = defineEmits<{ changed: []; contest: [request: TreatmentRequestView] }>();

const { t, locale } = useI18n();
const toast = useToast();
const KEY = 'huvela.worktime.treatment';
/** The row whose comment box is open, and what it holds. */
const active = ref<string | null>(null);
const comment = ref('');
const current = ref('');
const withdraw = useWithdrawTreatment(current);
const withdrawDeclared = useWithdrawDeclaredTime(current);
const withdrawContest = useWithdrawContest(current);
const decide = useDecideTreatment(current);
const answer = useAnswerContest(current);

const requests = computed(() => props.lists.requests.filter(item => item.state !== 'superseded'));
const showNames = computed(() => props.lens !== 'self');
const heading = (day: string | null, name: string | null) => {
  const date = day ? dayLabel(day, locale.value) : t(`${KEY}.list.no_day`);
  return showNames.value && name ? `${name} · ${date}` : date;
};
const time = (instant: string, zone: string) => wallTimeOf(instant, zone, locale.value);

function summary(item: TreatmentRequestView): string {
  return [
    ...item.operations.map(operation => (operation.kind === 'include' && operation.instant && operation.timeZone
      ? t(`${KEY}.list.include_at`, { time: time(operation.instant, operation.timeZone) })
      : t(`${KEY}.operations.${operation.kind}`))),
    ...item.justifications.map(justification => t(`${KEY}.deviations.${justification.deviation}`)),
  ].join(' · ');
}

const madeBy = (item: { origin: string; requesterName: string | null }) => (item.origin === 'worker'
  ? null
  : t(`${KEY}.list.made_by.${item.origin}`, { name: item.requesterName ?? t(`${KEY}.list.someone`) }));

function open(id: string) {
  active.value = active.value === id ? null : id;
  comment.value = '';
}

async function done(ok: unknown, message: string | undefined) {
  if (!ok) {
    toast.add({ title: message ?? t(`${KEY}.list.failed`), color: 'error', icon: 'i-lucide-circle-alert' });
    return;
  }
  active.value = null;
  comment.value = '';
  toast.add({ title: t(`${KEY}.list.saved`), color: 'success', icon: 'i-lucide-check' });
  emit('changed');
}

async function onWithdraw(kind: 'request' | 'declared' | 'contest', id: string, version: number) {
  current.value = id;
  if (kind === 'request') await done(await withdraw.run({}, { expectedVersion: version }), withdraw.message);
  else if (kind === 'declared') await done(await withdrawDeclared.run({}, { expectedVersion: version }), withdrawDeclared.message);
  else await done(await withdrawContest.run({}, { expectedVersion: version }), withdrawContest.message);
}

async function onDecide(id: string, outcome: Decision) {
  current.value = id;
  await done(await decide.run({ outcome, comment: comment.value.trim() || null }), decide.message);
}

async function onAnswer(id: string, version: number, outcome: ContestOutcome) {
  current.value = id;
  await done(await answer.run({ outcome, answer: comment.value }, { expectedVersion: version }), answer.message);
}

const commentMissing = computed(() => comment.value.trim() === '');
</script>

<template>
  <div class="flex flex-col gap-6">
    <UAlert
      v-if="lists.hidden > 0"
      icon="i-lucide-eye-off"
      color="neutral"
      variant="subtle"
      :title="t(`${KEY}.list.hidden`, { count: lists.hidden }, lists.hidden)"
    />
    <section
      v-if="requests.length > 0"
      class="flex flex-col gap-3"
    >
      <ImansSectionHeader :title="t(`${KEY}.list.requests`)" />
      <ul
        role="list"
        class="grid grid-cols-1 gap-3"
      >
        <li
          v-for="item in requests"
          :key="item.id"
          class="flex min-h-16 flex-col gap-2 rounded-md border border-default bg-default p-4"
        >
          <div class="flex flex-wrap items-center justify-between gap-2">
            <span class="font-heading text-base font-medium text-highlighted">{{ heading(item.operationalDay, item.personName) }}</span>
            <UBadge
              :label="t(`${KEY}.states.${item.state}`)"
              :color="stateColor(item.state)"
              variant="subtle"
            />
          </div>
          <span class="text-sm">{{ summary(item) }}</span>
          <span
            v-if="madeBy(item)"
            class="text-sm text-muted"
          >{{ madeBy(item) }}</span>
          <span
            v-if="item.reason"
            class="text-sm text-muted"
          >{{ t(`${KEY}.list.reason_was`, { reason: item.reason }) }}</span>
          <span
            v-if="item.needsSecondHolder && item.state === 'requested'"
            class="text-sm text-muted"
          >{{ t(`${KEY}.list.second_holder`) }}</span>
          <span
            v-if="item.state === 'needs_revision'"
            class="text-sm text-muted"
          >{{ t(`${KEY}.list.needs_revision`) }}</span>
          <span
            v-if="item.decisionComment"
            class="text-sm text-muted"
          >{{ t(`${KEY}.list.decision_comment`, { comment: item.decisionComment }) }}</span>
          <div
            v-if="lens === 'self'"
            class="flex flex-wrap gap-2"
          >
            <UButton
              v-if="item.state === 'draft' || item.state === 'requested' || item.state === 'needs_revision'"
              :label="t(`${KEY}.list.withdraw`)"
              color="neutral"
              variant="outline"
              :loading="withdraw.pending && current === item.id"
              @click="onWithdraw('request', item.id, item.version)"
            />
            <UButton
              v-if="item.state === 'applied' && item.origin !== 'worker'"
              :label="t(`${KEY}.list.contest`)"
              icon="i-lucide-message-square-warning"
              color="neutral"
              variant="outline"
              @click="emit('contest', item)"
            />
          </div>
          <div
            v-if="lens === 'team' && item.state === 'requested'"
            class="flex flex-col gap-2"
          >
            <div class="flex flex-wrap gap-2">
              <UButton
                :label="t(`${KEY}.list.approve`)"
                color="primary"
                :loading="decide.pending && current === item.id"
                @click="onDecide(item.id, 'approve')"
              />
              <UButton
                :label="t(`${KEY}.list.reject_or_return`)"
                color="neutral"
                variant="outline"
                :aria-expanded="active === item.id"
                @click="open(item.id)"
              />
            </div>
            <template v-if="active === item.id">
              <UFormField
                :name="`comment-${item.id}`"
                :label="t(`${KEY}.list.comment`)"
                required
              >
                <UTextarea
                  v-model="comment"
                  class="w-full"
                  :rows="2"
                />
              </UFormField>
              <div class="flex flex-wrap gap-2">
                <UButton
                  :label="t(`${KEY}.list.return`)"
                  color="neutral"
                  variant="outline"
                  :disabled="commentMissing"
                  @click="onDecide(item.id, 'return')"
                />
                <UButton
                  :label="t(`${KEY}.list.reject`)"
                  color="error"
                  variant="outline"
                  :disabled="commentMissing"
                  @click="onDecide(item.id, 'reject')"
                />
              </div>
            </template>
          </div>
        </li>
      </ul>
    </section>
    <section
      v-if="lists.declared.length > 0"
      class="flex flex-col gap-3"
    >
      <ImansSectionHeader :title="t(`${KEY}.list.declared`)" />
      <ul
        role="list"
        class="grid grid-cols-1 gap-3"
      >
        <li
          v-for="item in lists.declared"
          :key="item.id"
          class="flex min-h-16 flex-col gap-2 rounded-md border border-default bg-default p-4"
        >
          <div class="flex flex-wrap items-center justify-between gap-2">
            <span class="font-heading text-base font-medium text-highlighted">{{ heading(item.operationalDay, item.personName) }}</span>
            <UBadge
              :label="t(`${KEY}.declared_states.${item.state}`)"
              :color="stateColor(item.state)"
              variant="subtle"
            />
          </div>
          <span class="text-sm">{{ t(`${KEY}.list.interval`, { from: time(item.startsAt, item.timeZone), to: time(item.endsAt, item.timeZone) }) }}</span>
          <span
            v-if="madeBy(item)"
            class="text-sm text-muted"
          >{{ madeBy(item) }}</span>
          <span
            v-if="item.note"
            class="text-sm text-muted"
          >{{ item.note }}</span>
          <span
            v-if="item.decisionComment"
            class="text-sm text-muted"
          >{{ t(`${KEY}.list.decision_comment`, { comment: item.decisionComment }) }}</span>
          <div
            v-if="lens === 'self' && item.state === 'requested'"
            class="flex flex-wrap gap-2"
          >
            <UButton
              :label="t(`${KEY}.list.withdraw`)"
              color="neutral"
              variant="outline"
              :loading="withdrawDeclared.pending && current === item.id"
              @click="onWithdraw('declared', item.id, item.version)"
            />
          </div>
        </li>
      </ul>
    </section>
    <section
      v-if="lists.contests.length > 0"
      class="flex flex-col gap-3"
    >
      <ImansSectionHeader :title="t(`${KEY}.list.contests`)" />
      <ul
        role="list"
        class="grid grid-cols-1 gap-3"
      >
        <li
          v-for="item in lists.contests"
          :key="item.id"
          class="flex min-h-16 flex-col gap-2 rounded-md border border-default bg-default p-4"
        >
          <div class="flex flex-wrap items-center justify-between gap-2">
            <span class="font-heading text-base font-medium text-highlighted">{{ heading(item.operationalDay, item.personName) }}</span>
            <UBadge
              :label="t(`${KEY}.contest_states.${item.state}`)"
              :color="stateColor(item.state)"
              variant="subtle"
            />
          </div>
          <span class="text-sm text-muted">{{ t(`${KEY}.contest_targets.${item.target}`) }}</span>
          <span class="text-sm">{{ item.text }}</span>
          <span
            v-if="item.answer"
            class="text-sm text-muted"
          >{{ t(`${KEY}.list.answer_was`, { answer: item.answer }) }}</span>
          <div
            v-if="lens === 'self' && item.state === 'open'"
            class="flex flex-wrap gap-2"
          >
            <UButton
              :label="t(`${KEY}.list.withdraw`)"
              color="neutral"
              variant="outline"
              :loading="withdrawContest.pending && current === item.id"
              @click="onWithdraw('contest', item.id, item.version)"
            />
          </div>
          <div
            v-if="lens === 'time' && item.state === 'open'"
            class="flex flex-col gap-2"
          >
            <div class="flex flex-wrap gap-2">
              <UButton
                :label="t(`${KEY}.list.answer`)"
                color="neutral"
                variant="outline"
                :aria-expanded="active === item.id"
                @click="open(item.id)"
              />
            </div>
            <template v-if="active === item.id">
              <UFormField
                :name="`answer-${item.id}`"
                :label="t(`${KEY}.list.answer_label`)"
                required
              >
                <UTextarea
                  v-model="comment"
                  class="w-full"
                  :rows="3"
                />
              </UFormField>
              <div class="flex flex-wrap gap-2">
                <UButton
                  :label="t(`${KEY}.contest_states.upheld`)"
                  color="primary"
                  :disabled="commentMissing"
                  @click="onAnswer(item.id, item.version, 'upheld')"
                />
                <UButton
                  :label="t(`${KEY}.contest_states.partly_upheld`)"
                  color="neutral"
                  variant="outline"
                  :disabled="commentMissing"
                  @click="onAnswer(item.id, item.version, 'partly_upheld')"
                />
                <UButton
                  :label="t(`${KEY}.contest_states.dismissed`)"
                  color="neutral"
                  variant="outline"
                  :disabled="commentMissing"
                  @click="onAnswer(item.id, item.version, 'dismissed')"
                />
              </div>
            </template>
          </div>
        </li>
      </ul>
    </section>
  </div>
</template>

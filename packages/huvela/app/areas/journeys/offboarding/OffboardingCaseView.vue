<script setup lang="ts">
/**
 * One Offboarding Case for HR (`/huvela/journeys/offboarding/[id]`): the case's road as stages, the
 * notice timeline (the Notice Record's dates and each legal deadline the pack returned, on a lane
 * timeline from `@3xl` with the table of dates and their source as its twin, the only form on a
 * phone), the Dismissal Assessment with what HR attested, the Need-to-know List of an undisclosed
 * case, the Communication, the Holdings, the Work Hand-over, the Exit Conversation and the Rehire
 * Note. Each action is the case's own command; the case changes no fact itself, and the
 * Communication is where the termination is applied, never earlier.
 */
import { computed, ref } from 'vue';
import { HuvelaRegion } from '../../../kernel/screens';
import { useTimeFormat } from '../../../kernel/time';
import { LaneTimeline, StageTrack, fitScale, useLaneTimelineCopy, useStageTrackCopy } from '../../../kernel/visual';
import AttestForm from './AttestForm.vue';
import CommunicationForm from './CommunicationForm.vue';
import ExitConversationForm from './ExitConversationForm.vue';
import HandoverList from './HandoverList.vue';
import NeedToKnowForm from './NeedToKnowForm.vue';
import OffboardingPlanForm from './OffboardingPlanForm.vue';
import { useOffboardingCase, useOffboardingCommands } from './queries';
import RehireNoteForm from './RehireNoteForm.vue';
import {
  type NoticeEntry, type OffboardingCaseView as CaseDetail, STATE_COLORS, type StoredFinding, addDays, caseStages, noticeEntries, noticeLanes, sourceLabelKey,
} from './types';
import WithdrawOffboardingForm from './WithdrawOffboardingForm.vue';

const props = defineProps<{ caseId: string }>();

const { t, te } = useI18n();
const format = useTimeFormat();
const confirm = useImansConfirm();
const commands = useOffboardingCommands();
const KEY = 'huvela.journeys.offboarding';
const query = useOffboardingCase(() => props.caseId);
const stageCopy = useStageTrackCopy(() => t(`${KEY}.case.stages_title`));
const laneCopy = useLaneTimelineCopy(() => t(`${KEY}.timeline.title`));

const planOpen = ref(false);
const attestOpen = ref(false);
const attesting = ref<StoredFinding | null>(null);
const memberOpen = ref(false);
const communicationOpen = ref(false);
const withdrawOpen = ref(false);
const exitOpen = ref(false);
const rehireOpen = ref(false);
const actionError = ref<string | null>(null);

const view = computed<CaseDetail | null>(() => query.data ?? null);
const notice = computed(() => view.value?.notices.at(-1) ?? null);
const stages = computed(() => (view.value ? caseStages(view.value.state, step => t(`${KEY}.states.${step}`)) : []));
const entryLabel = (entry: NoticeEntry) => t(entry.labelKey, entry.params ?? {});
const entries = computed(() => (notice.value ? noticeEntries(notice.value, view.value?.communication?.communicatedAt ?? null) : []));
const lanes = computed(() => (notice.value
  ? noticeLanes(notice.value, entries.value, {
      notice: t(`${KEY}.timeline.notice_lane`),
      deadlines: t(`${KEY}.timeline.deadlines_lane`),
      label: entryLabel,
      regime: t(`${KEY}.regimes.${notice.value.regime}`),
    })
  : []));
const range = computed(() => {
  const days = entries.value.map(entry => entry.on).sort();
  const first = days[0];
  const last = days.at(-1);
  if (!first || !last) return null;
  return { from: addDays(first, -3), to: addDays(last, 4) };
});
const scale = computed(() => (range.value ? fitScale(range.value) : 'week'));

const sourceLabel = (source: string) => {
  const key = sourceLabelKey(source);
  return key ? t(key) : source;
};
const codeLabel = (code: string) => (te(`${KEY}.assessment.codes.${code}`) ? t(`${KEY}.assessment.codes.${code}`) : code);
const warningLabel = (code: string, params: Readonly<Record<string, string | number>> = {}) => (te(`${KEY}.warnings.${code}`) ? t(`${KEY}.warnings.${code}`, params) : code);
const OUTCOME_COLORS: Readonly<Record<string, 'neutral' | 'info' | 'warning' | 'error' | 'success'>> = {
  none: 'success', clear: 'success', warn: 'warning', review: 'warning', block: 'error', unknown: 'neutral',
};
const OUTCOME_ICONS: Readonly<Record<string, string>> = {
  none: 'i-lucide-check', clear: 'i-lucide-check', warn: 'i-lucide-triangle-alert', review: 'i-lucide-scale', block: 'i-lucide-octagon-x', unknown: 'i-lucide-circle-help',
};
const needsAttestation = (finding: StoredFinding) => finding.outcome === 'unknown' && finding.attestation === null;

function attestFinding(finding: StoredFinding): void {
  attesting.value = finding;
  attestOpen.value = true;
}

/** Runs a command that takes only the case, after a yes-or-no confirmation. */
async function runConfirmed(command: 'open' | 'assess' | 'submit' | 'close', copyKey: string): Promise<void> {
  const current = view.value;
  if (!current) return;
  const ok = await confirm({ title: t(`${KEY}.case.${copyKey}.title`), description: t(`${KEY}.case.${copyKey}.description`), confirmLabel: t(`${KEY}.case.${copyKey}.submit`) });
  if (!ok) return;
  actionError.value = null;
  const done = await commands[command].run({ caseId: current.id }, { expectedVersion: current.version });
  if (!done) {
    actionError.value = commands[command].message ?? null;
    return;
  }
  await query.refresh();
}

async function offerExit(): Promise<void> {
  const current = view.value;
  if (!current) return;
  const ok = await confirm({ title: t(`${KEY}.exit.offer_title`), description: t(`${KEY}.exit.offer_description`), confirmLabel: t(`${KEY}.exit.offer_submit`) });
  if (!ok) return;
  actionError.value = null;
  const done = await commands.offerExit.run({ caseId: current.id, scheduledOn: null });
  if (!done) {
    actionError.value = commands.offerExit.message ?? null;
    return;
  }
  await query.refresh();
}

async function confirmRehire(): Promise<void> {
  const note = view.value?.rehireNote;
  if (!note) return;
  const ok = await confirm({ title: t(`${KEY}.rehire.confirm_title`), description: t(`${KEY}.rehire.confirm_description`), confirmLabel: t(`${KEY}.rehire.confirm_submit`) });
  if (!ok) return;
  actionError.value = null;
  const done = await commands.confirmRehire.run({ noteId: note.id }, { expectedVersion: note.version });
  if (!done) {
    actionError.value = commands.confirmRehire.message ?? null;
    return;
  }
  await query.refresh();
}

const refresh = () => query.refresh();
</script>

<template>
  <HuvelaRegion :query="query">
    <template #default="{ data }">
      <div class="@container flex flex-col gap-6">
        <section class="flex flex-col gap-3">
          <div class="flex flex-wrap items-center gap-2">
            <h2 class="font-heading text-lg font-medium text-highlighted">
              {{ data.personName ?? t(`${KEY}.list.confidential`) }}
            </h2>
            <UBadge
              :label="t(`${KEY}.states.${data.state}`)"
              :color="STATE_COLORS[data.state]"
              variant="subtle"
            />
            <UBadge
              :icon="data.disclosed ? 'i-lucide-eye' : 'i-lucide-eye-off'"
              :label="t(data.disclosed ? `${KEY}.disclosed` : `${KEY}.undisclosed`)"
              color="neutral"
              variant="outline"
            />
            <UBadge
              v-if="data.initiator"
              :label="t(`${KEY}.initiators.${data.initiator}`)"
              color="neutral"
              variant="outline"
            />
          </div>
          <p class="text-sm text-muted">
            <template v-if="data.modality">
              {{ t(`${KEY}.modalities.${data.modality}`) }}
            </template>
            <template v-if="data.lastDayWorked">
              · {{ t(`${KEY}.list.last_day`, { date: format.date(data.lastDayWorked) }) }}
            </template>
          </p>
          <p
            v-if="data.justification"
            class="text-sm text-muted"
          >
            {{ t(`${KEY}.case.justification`, { text: data.justification }) }}
          </p>
          <div
            v-if="data.may.manage"
            class="flex flex-wrap gap-2"
          >
            <UButton
              v-if="data.state === 'requested'"
              icon="i-lucide-folder-open"
              :label="t(`${KEY}.case.open.submit`)"
              :loading="commands.open.pending"
              @click="runConfirmed('open', 'open')"
            />
            <UButton
              v-if="data.may.plan"
              icon="i-lucide-calendar-range"
              :label="t(data.notices.length > 0 ? `${KEY}.plan.revise_title` : `${KEY}.plan.title`)"
              :color="data.notices.length > 0 ? 'neutral' : 'primary'"
              :variant="data.notices.length > 0 ? 'outline' : 'solid'"
              @click="planOpen = true"
            />
            <UButton
              v-if="data.may.plan && data.notices.length > 0"
              icon="i-lucide-shield-check"
              color="neutral"
              variant="outline"
              :label="t(`${KEY}.case.assess.submit`)"
              :loading="commands.assess.pending"
              @click="runConfirmed('assess', 'assess')"
            />
            <UButton
              v-if="data.may.submit"
              icon="i-lucide-send"
              :label="t(`${KEY}.case.submit.submit`)"
              :loading="commands.submit.pending"
              @click="runConfirmed('submit', 'submit')"
            />
            <UButton
              v-if="data.may.communicate"
              icon="i-lucide-message-square-text"
              :label="t(`${KEY}.communication.title`)"
              @click="communicationOpen = true"
            />
            <UButton
              v-if="data.may.close"
              icon="i-lucide-archive"
              :label="t(`${KEY}.case.close.submit`)"
              :loading="commands.close.pending"
              @click="runConfirmed('close', 'close')"
            />
            <UButton
              v-if="!data.disclosed && data.state !== 'requested'"
              icon="i-lucide-user-round-plus"
              color="neutral"
              variant="outline"
              :label="t(`${KEY}.members.add_title`)"
              @click="memberOpen = true"
            />
            <UButton
              v-if="data.may.withdraw"
              icon="i-lucide-circle-x"
              color="error"
              variant="outline"
              :label="t(`${KEY}.withdraw.title`)"
              @click="withdrawOpen = true"
            />
          </div>
          <p
            v-if="data.state === 'communicated' && data.openStatutoryItems > 0"
            class="text-sm text-muted"
          >
            {{ t(`${KEY}.case.statutory_open`, { count: data.openStatutoryItems }, data.openStatutoryItems) }}
          </p>
          <ImansFormError :message="actionError" />
        </section>

        <StageTrack
          :stages="stages"
          :copy="stageCopy"
        />

        <section class="flex flex-col gap-3">
          <ImansSectionHeader :title="t(`${KEY}.timeline.title`)" />
          <p
            v-if="!notice"
            class="text-sm text-muted"
          >
            {{ t(`${KEY}.timeline.empty`) }}
          </p>
          <template v-else>
            <dl class="grid grid-cols-1 gap-2 text-sm @3xl:grid-cols-3">
              <div class="flex flex-col">
                <dt class="text-muted">
                  {{ t(`${KEY}.plan.regime`) }}
                </dt>
                <dd class="text-highlighted">
                  {{ t(`${KEY}.regimes.${notice.regime}`) }}
                </dd>
              </div>
              <div class="flex flex-col">
                <dt class="text-muted">
                  {{ t(`${KEY}.timeline.days`) }}
                </dt>
                <dd class="text-highlighted">
                  {{ t(`${KEY}.timeline.days_value`, { base: notice.baseDays, proportional: notice.proportionalDays }) }}
                </dd>
              </div>
              <div class="flex flex-col">
                <dt class="text-muted">
                  {{ t(`${KEY}.timeline.revision`) }}
                </dt>
                <dd class="text-highlighted">
                  {{ t(`${KEY}.timeline.revision_value`, { revision: notice.revision, source: t(`${KEY}.notice_sources.${notice.source}`) }) }}
                </dd>
              </div>
            </dl>
            <ul
              v-if="notice.warnings.length > 0"
              role="list"
              class="flex flex-col gap-2"
            >
              <li
                v-for="warning in notice.warnings"
                :key="warning.code"
              >
                <UAlert
                  icon="i-lucide-triangle-alert"
                  color="warning"
                  variant="subtle"
                  :title="warningLabel(warning.code, warning.params)"
                />
              </li>
            </ul>
            <div
              v-if="range"
              class="hidden @3xl:block"
            >
              <LaneTimeline
                :lanes="lanes"
                :scale="scale"
                :range="range"
                :copy="laneCopy"
              />
            </div>
            <ul
              role="list"
              class="flex flex-col divide-y divide-default rounded-md border border-default"
              :aria-label="t(`${KEY}.timeline.table`)"
            >
              <li
                v-for="entry in entries"
                :key="entry.id"
                class="flex min-h-16 flex-col gap-1 p-3 @3xl:flex-row @3xl:items-center @3xl:justify-between"
              >
                <span class="flex flex-col gap-1">
                  <span class="font-medium text-highlighted">{{ entryLabel(entry) }}</span>
                  <span class="text-sm text-muted">{{ t(`${KEY}.timeline.sources.${entry.source}`) }}</span>
                </span>
                <span class="text-sm text-highlighted">{{ format.date(entry.on) }}</span>
              </li>
            </ul>
          </template>
        </section>

        <section class="flex flex-col gap-3">
          <ImansSectionHeader :title="t(`${KEY}.assessment.title`)" />
          <p
            v-if="!data.assessment"
            class="text-sm text-muted"
          >
            {{ t(`${KEY}.assessment.empty`) }}
          </p>
          <template v-else>
            <div class="flex flex-wrap items-center gap-2">
              <UBadge
                :icon="OUTCOME_ICONS[data.protection]"
                :label="t(`${KEY}.assessment.outcomes.${data.protection}`)"
                :color="OUTCOME_COLORS[data.protection]"
                variant="subtle"
              />
              <span class="text-sm text-muted">
                {{ t(`${KEY}.assessment.window`, { from: format.date(data.assessment.windowFrom), until: format.date(data.assessment.windowUntil) }) }}
              </span>
              <UBadge
                v-if="!data.assessment.current"
                icon="i-lucide-history"
                :label="t(`${KEY}.assessment.not_current`)"
                color="warning"
                variant="outline"
              />
            </div>
            <ul
              role="list"
              class="flex flex-col divide-y divide-default"
            >
              <li
                v-for="finding in data.assessment.findings"
                :key="`${finding.source}:${finding.code}`"
                class="flex min-h-16 flex-col gap-2 py-3 @3xl:flex-row @3xl:items-center @3xl:justify-between"
              >
                <span class="flex flex-col gap-1">
                  <span class="font-medium text-highlighted">{{ sourceLabel(finding.source) }}</span>
                  <span class="text-sm text-muted">{{ codeLabel(finding.code) }}</span>
                  <span
                    v-if="finding.attestation"
                    class="text-sm text-muted"
                  >{{ t(`${KEY}.assessment.attested`, { text: finding.attestation }) }}</span>
                </span>
                <span class="flex flex-wrap items-center gap-2">
                  <UBadge
                    :icon="OUTCOME_ICONS[finding.outcome]"
                    :label="t(`${KEY}.assessment.outcomes.${finding.outcome}`)"
                    :color="OUTCOME_COLORS[finding.outcome]"
                    variant="subtle"
                  />
                  <UButton
                    v-if="data.may.plan && data.assessment.noticeRevision === data.notices.at(-1)?.revision && needsAttestation(finding)"
                    icon="i-lucide-pen-line"
                    color="neutral"
                    variant="outline"
                    :label="t(`${KEY}.assessment.attest_title`)"
                    @click="attestFinding(finding)"
                  />
                </span>
              </li>
            </ul>
          </template>
        </section>

        <section
          v-if="!data.disclosed"
          class="flex flex-col gap-3"
        >
          <ImansSectionHeader :title="t(`${KEY}.members.title`)" />
          <p class="text-sm text-muted">
            {{ t(`${KEY}.members.help`) }}
          </p>
          <ul
            role="list"
            class="flex flex-col divide-y divide-default"
          >
            <li
              v-for="(member, index) in data.members"
              :key="member.personId ?? `hidden-${index}`"
              class="flex min-h-16 flex-col justify-center gap-1 py-2"
            >
              <span class="font-medium text-highlighted">{{ member.name ?? t(`${KEY}.hidden`) }}</span>
              <span class="text-sm text-muted">{{ t(`${KEY}.members.added_at`, { at: format.instant(member.addedAt) }) }}</span>
            </li>
          </ul>
        </section>

        <section
          v-if="data.communication"
          class="flex flex-col gap-3"
        >
          <ImansSectionHeader :title="t(`${KEY}.communication.recorded_title`)" />
          <dl class="grid grid-cols-1 gap-2 text-sm @3xl:grid-cols-3">
            <div class="flex flex-col">
              <dt class="text-muted">
                {{ t(`${KEY}.communication.communicated_at`) }}
              </dt>
              <dd class="text-highlighted">
                {{ format.instant(data.communication.communicatedAt) }}
              </dd>
            </div>
            <div class="flex flex-col">
              <dt class="text-muted">
                {{ t(`${KEY}.communication.mode`) }}
              </dt>
              <dd class="text-highlighted">
                {{ t(`${KEY}.communication.modes.${data.communication.mode}`) }}
              </dd>
            </div>
            <div class="flex flex-col">
              <dt class="text-muted">
                {{ t(`${KEY}.communication.acknowledgement`) }}
              </dt>
              <dd class="text-highlighted">
                {{ t(`${KEY}.communication.acknowledgements.${data.communication.acknowledgement}`) }}
              </dd>
            </div>
          </dl>
          <p
            v-if="data.communication.witnesses.length > 0"
            class="text-sm text-muted"
          >
            {{ t(`${KEY}.communication.witnessed_by`, { names: data.communication.witnesses.join(', ') }) }}
          </p>
        </section>

        <section
          v-if="data.state === 'communicated' || data.state === 'closed' || data.holdings.length > 0"
          class="flex flex-col gap-3"
        >
          <ImansSectionHeader :title="t(`${KEY}.holdings.title`)" />
          <p
            v-if="data.holdings.length === 0 && data.holdingsUnanswered.length === 0"
            class="text-sm text-muted"
          >
            {{ t(`${KEY}.holdings.empty`) }}
          </p>
          <ul
            v-if="data.holdings.length > 0"
            role="list"
            class="flex flex-col divide-y divide-default"
          >
            <li
              v-for="holding in data.holdings"
              :key="`${holding.source}:${holding.ref}:${holding.label}`"
              class="flex min-h-16 flex-col justify-center gap-1 py-2"
            >
              <span class="font-medium text-highlighted">{{ holding.label }}</span>
              <span class="text-sm text-muted">
                {{ t(`huvela.journeys.engine.holdings.actions.${holding.proposedAction}`) }}
                <template v-if="holding.due"> · {{ t(`${KEY}.holdings.due`, { date: format.date(holding.due) }) }}</template>
              </span>
            </li>
          </ul>
          <UAlert
            v-if="data.holdingsUnanswered.length > 0"
            icon="i-lucide-circle-help"
            color="neutral"
            variant="subtle"
            :title="t(`${KEY}.holdings.unanswered`, { sources: data.holdingsUnanswered.join(', ') })"
          />
        </section>

        <HandoverList
          :case-id="data.id"
          :version="data.version"
          :items="data.handover"
          :editable="data.may.manage && data.state !== 'closed' && data.state !== 'withdrawn' && data.state !== 'rejected'"
          @saved="refresh"
        />

        <section
          v-if="data.exitConversation || data.may.offerExit"
          class="flex flex-col gap-3"
        >
          <ImansSectionHeader :title="t(`${KEY}.exit.title`)" />
          <p class="text-sm text-muted">
            {{ t(`${KEY}.exit.help`) }}
          </p>
          <div
            v-if="data.exitConversation"
            class="flex flex-col gap-2"
          >
            <div class="flex flex-wrap items-center gap-2">
              <UBadge
                :label="t(`${KEY}.exit.states.${data.exitConversation.state}`)"
                color="neutral"
                variant="subtle"
              />
              <span
                v-if="data.exitConversation.heldOn"
                class="text-sm text-muted"
              >{{ t(`${KEY}.exit.held_value`, { date: format.date(data.exitConversation.heldOn) }) }}</span>
            </div>
            <p
              v-if="data.exitConversation.hidden"
              class="text-sm text-muted"
            >
              {{ t(`${KEY}.exit.hidden`) }}
            </p>
            <template v-else>
              <p
                v-if="data.exitConversation.departureFactors.length > 0"
                class="text-sm text-highlighted"
              >
                {{ data.exitConversation.departureFactors.map(factor => t(`${KEY}.exit.factors.${factor}`)).join(', ') }}
              </p>
              <p
                v-if="data.exitConversation.notes"
                class="text-sm whitespace-pre-line text-highlighted"
              >
                {{ data.exitConversation.notes }}
              </p>
            </template>
          </div>
          <div class="flex flex-wrap gap-2">
            <UButton
              v-if="data.may.offerExit"
              icon="i-lucide-messages-square"
              color="neutral"
              variant="outline"
              :label="t(`${KEY}.exit.offer_title`)"
              :loading="commands.offerExit.pending"
              @click="offerExit"
            />
            <UButton
              v-if="data.may.recordExit"
              icon="i-lucide-notebook-pen"
              color="neutral"
              variant="outline"
              :label="t(`${KEY}.exit.record_title`)"
              @click="exitOpen = true"
            />
          </div>
        </section>

        <section
          v-if="data.rehireNote || data.may.setRehireNote"
          class="flex flex-col gap-3"
        >
          <ImansSectionHeader :title="t(`${KEY}.rehire.section_title`)" />
          <div
            v-if="data.rehireNote"
            class="flex flex-col gap-2"
          >
            <div class="flex flex-wrap items-center gap-2">
              <UBadge
                :label="t(`${KEY}.rehire.categories.${data.rehireNote.category}`)"
                color="neutral"
                variant="outline"
              />
              <UBadge
                :icon="data.rehireNote.state === 'confirmed' ? 'i-lucide-badge-check' : 'i-lucide-hourglass'"
                :label="t(`${KEY}.rehire.states.${data.rehireNote.state}`)"
                :color="data.rehireNote.state === 'confirmed' ? 'info' : 'neutral'"
                variant="subtle"
              />
              <span class="text-sm text-muted">{{ t(`${KEY}.rehire.expires`, { date: format.date(data.rehireNote.expiresOn) }) }}</span>
            </div>
            <p class="text-sm whitespace-pre-line text-highlighted">
              {{ data.rehireNote.note }}
            </p>
            <div
              v-if="data.may.setRehireNote && data.rehireNote.state === 'set' && !data.rehireNote.setByMe"
              class="flex flex-wrap gap-2"
            >
              <UButton
                icon="i-lucide-badge-check"
                color="neutral"
                variant="outline"
                :label="t(`${KEY}.rehire.confirm_submit`)"
                :loading="commands.confirmRehire.pending"
                @click="confirmRehire"
              />
            </div>
          </div>
          <div
            v-else
            class="flex flex-wrap gap-2"
          >
            <UButton
              icon="i-lucide-file-lock"
              color="neutral"
              variant="outline"
              :label="t(`${KEY}.rehire.title`)"
              @click="rehireOpen = true"
            />
          </div>
        </section>

        <OffboardingPlanForm
          v-model:open="planOpen"
          :view="data"
          @saved="refresh"
        />
        <AttestForm
          v-if="data.assessment"
          v-model:open="attestOpen"
          :case-id="data.id"
          :source="attesting?.source ?? null"
          :code="attesting?.code ?? null"
          :version="data.assessment.version"
          @saved="refresh"
        />
        <NeedToKnowForm
          v-model:open="memberOpen"
          :case-id="data.id"
          :version="data.version"
          @saved="refresh"
        />
        <CommunicationForm
          v-model:open="communicationOpen"
          :view="data"
          @saved="refresh"
        />
        <WithdrawOffboardingForm
          v-model:open="withdrawOpen"
          :case-id="data.id"
          :version="data.version"
          :communicated="data.communication !== null"
          @saved="refresh"
        />
        <ExitConversationForm
          v-model:open="exitOpen"
          :case-id="data.id"
          :exit="data.exitConversation"
          @saved="refresh"
        />
        <RehireNoteForm
          v-model:open="rehireOpen"
          :case-id="data.id"
          @saved="refresh"
        />
      </div>
    </template>
  </HuvelaRegion>
</template>

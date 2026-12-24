<script setup lang="ts">
/**
 * An Approval Case's page body (ADR 0007): what is asked; the route as a stage track, each stage
 * with its seats, quorum, Substitutes ("acted for …"), due date and overdue mark, escalation and
 * the lock of a stage a Country Pack requires; beneath the selected stage, who is asked in it and
 * what they decided, and under the current stage the decision form (`DecisionPanel`) when the
 * viewer may decide, or the hand-over of a blocked stage for a manager of approvals. The decision
 * trail of every round is the track's list twin.
 *
 * The requester (or a manager of approvals) may withdraw an open case. Every action goes through
 * the case's own commands; `changed` tells the page to read the case again.
 */
import { computed, ref, watch } from 'vue';
import { profileKeyLabel } from '../access';
import { useHuvelaCommand } from '../screens';
import { useTimeFormat } from '../time';
import { type Stage, StageTrack, useStageTrackCopy } from '../visual';
import DecisionPanel from './DecisionPanel.vue';
import { type CaseStatus, type CaseTrail, type StepState, factName, factValue, quorumText, ruleText } from './forms';
import { useApproverSearch } from './queries';
import { caseStages, stageIdOf } from './track';

const props = defineProps<{ trail: CaseTrail }>();
const emit = defineEmits<{ changed: [status: CaseStatus] }>();

const { t, te } = useI18n();
const format = useTimeFormat();
const confirm = useImansConfirm();
const toast = useToast();

const profileNames = { profile: (key: string) => profileKeyLabel(key, t), fact: (key: string) => factName(key, t, te) };
const someone = computed(() => t('huvela.approvals.panel.someone'));

const STATE_COLORS = { pending: 'info', returned: 'warning', approved: 'success', rejected: 'error', withdrawn: 'neutral', expired: 'neutral', cancelled: 'neutral' } as const;
const STEP_COLORS: Record<StepState, 'info' | 'success' | 'error' | 'warning' | 'neutral'> = {
  pending: 'info',
  approved: 'success',
  rejected: 'error',
  returned: 'warning',
  not_needed: 'neutral',
  superseded: 'neutral',
  removed: 'neutral',
  withdrawn: 'neutral',
};

const stages = computed(() => caseStages(props.trail, t, someone.value));
const trackCopy = useStageTrackCopy(() => t('huvela.approvals.track.title'));
const selected = ref<string>();
// A new round or stage brings the selection back to where the case stands.
watch(() => [props.trail.round, props.trail.stageIndex], () => {
  selected.value = undefined;
});

const facts = computed(() => Object.entries(props.trail.facts));
const factDisplay = (name: string, value: unknown) => {
  const presented = props.trail.presentedFacts?.[name];
  if (presented !== undefined) {
    const word = (part: string) => part.startsWith('huvela.') ? (te(part) ? t(part) : '—') : part;
    return typeof presented === 'string' ? word(presented) : presented?.map(word).join(' · ') || '—';
  }
  if (typeof value === 'string' && /^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i.test(value)) return '—';
  if (typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value)) return format.date(value);
  return factValue(value, t, te);
};
const caseStage = (stage: Stage) => stages.value.find(item => item.id === stage.id) ?? null;
const isCaseStage = (stage: Stage) => props.trail.stageIndex !== null && stage.id === stageIdOf(props.trail.stageIndex);

const searchText = ref('');
const reassignTo = ref('');
const reassignReason = ref('');
const withdrawing = useHuvelaCommand<{ reason: string | null }, CaseStatus>('POST', () => `/api/huvela/ui/approvals/cases/${props.trail.id}/withdraw`);
const reassigning = useHuvelaCommand<{ personId: string; reason: string }, CaseStatus>('POST', () => `/api/huvela/ui/approvals/cases/${props.trail.id}/reassign`);
const matches = useApproverSearch(searchText);
const personItems = computed(() => (matches.data ?? []).map(person => ({ value: person.personId, label: person.displayName })));

async function withdraw() {
  const confirmed = await confirm({
    title: t('huvela.approvals.panel.withdraw.title'),
    description: t('huvela.approvals.panel.withdraw.description'),
    confirmLabel: t('huvela.approvals.panel.withdraw.confirm'),
    destructive: true,
  });
  if (!confirmed) return;
  const done = await withdrawing.run({ reason: null }, { expectedVersion: props.trail.version });
  if (!done) {
    toast.add({ title: withdrawing.message, color: 'error', icon: 'i-lucide-circle-alert' });
    return;
  }
  emit('changed', done);
}

async function reassign() {
  const done = await reassigning.run({ personId: reassignTo.value, reason: reassignReason.value.trim() }, { expectedVersion: props.trail.version });
  if (!done) return;
  reassignTo.value = '';
  reassignReason.value = '';
  emit('changed', done);
}

const decisionsOf = (stage: Stage) => caseStage(stage)?.decisions ?? [];
</script>

<template>
  <div class="flex flex-col gap-6">
    <UCard>
      <div class="flex flex-col gap-3">
        <div class="flex flex-wrap items-center justify-between gap-3">
          <h2 class="font-heading text-lg font-medium text-highlighted">
            {{ t(trail.requestLabelKey) }}
          </h2>
          <UBadge
            :label="t(`huvela.approvals.states.${trail.state}`)"
            :color="STATE_COLORS[trail.state]"
            variant="subtle"
          />
        </div>
        <dl class="grid grid-cols-1 gap-3 text-sm @md:grid-cols-2">
          <div class="flex flex-col gap-1">
            <dt class="text-muted">
              {{ t('huvela.approvals.panel.requester') }}
            </dt>
            <dd>{{ trail.requester.name ?? someone }}</dd>
          </div>
          <div class="flex flex-col gap-1">
            <dt class="text-muted">
              {{ t('huvela.approvals.panel.opened') }}
            </dt>
            <dd>{{ format.instant(trail.openedAt) }}</dd>
          </div>
          <div
            v-for="[name, value] in facts"
            :key="name"
            class="flex flex-col gap-1"
          >
            <dt class="text-muted">
              {{ factName(name, t, te) }}
            </dt>
            <dd>{{ factDisplay(name, value) }}</dd>
          </div>
          <div
            v-if="trail.members"
            class="flex flex-col gap-1"
          >
            <dt class="text-muted">
              {{ t('huvela.approvals.panel.members') }}
            </dt>
            <dd>{{ t('huvela.approvals.panel.member_count', { count: trail.members.length }) }}</dd>
          </div>
          <div
            v-if="trail.expiresOn && (trail.state === 'pending' || trail.state === 'returned')"
            class="flex flex-col gap-1"
          >
            <dt class="text-muted">
              {{ t('huvela.approvals.panel.expires') }}
            </dt>
            <dd>{{ format.date(trail.expiresOn) }}</dd>
          </div>
        </dl>
        <p
          v-if="trail.state === 'returned'"
          class="text-sm text-muted"
        >
          {{ t('huvela.approvals.panel.returned_note') }}
        </p>
        <p
          v-if="trail.personsExcluded"
          class="text-sm text-muted"
        >
          {{ t('huvela.approvals.panel.persons_excluded') }}
        </p>
        <div
          v-if="trail.requestLink || trail.viewer.withdraw"
          class="flex flex-wrap gap-3"
        >
          <UButton
            v-if="trail.requestLink"
            :label="t('huvela.approvals.panel.open_request')"
            :to="trail.requestLink"
            icon="i-lucide-arrow-right"
            color="neutral"
            variant="outline"
          />
          <UButton
            v-if="trail.viewer.withdraw"
            :label="t('huvela.approvals.panel.withdraw.action')"
            icon="i-lucide-undo-2"
            color="neutral"
            variant="outline"
            :loading="withdrawing.pending"
            @click="withdraw()"
          />
        </div>
      </div>
    </UCard>

    <section class="flex flex-col gap-3">
      <ImansSectionHeader
        :title="t('huvela.approvals.track.title')"
        :description="t('huvela.approvals.track.description')"
      />
      <UAlert
        v-if="trail.blocked"
        :title="t('huvela.approvals.panel.blocked.title')"
        :description="t('huvela.approvals.panel.blocked.description')"
        color="warning"
        variant="subtle"
        icon="i-lucide-circle-alert"
      />
      <StageTrack
        v-model:selected="selected"
        :stages="stages"
        :copy="trackCopy"
      >
        <template #stage="{ stage }">
          <div class="flex flex-col gap-4">
            <UCard>
              <div class="flex flex-col gap-3">
                <div class="flex flex-wrap items-center justify-between gap-2">
                  <h3 class="font-heading font-medium text-highlighted">
                    {{ stage.label }}
                  </h3>
                  <span
                    v-if="caseStage(stage)"
                    class="text-sm text-muted"
                  >
                    {{ quorumText(caseStage(stage)!.definition.quorum, t) }}
                  </span>
                </div>
                <p
                  v-if="caseStage(stage)?.definition.escalation"
                  class="text-sm text-muted"
                >
                  {{ t('huvela.approvals.track.escalation', { rule: ruleText(caseStage(stage)!.definition.escalation!, t, profileNames) }) }}
                </p>
                <p
                  v-if="caseStage(stage)?.steps.length === 0"
                  class="text-sm text-muted"
                >
                  {{ stage.state === 'waiting' ? t('huvela.approvals.track.not_asked_yet') : t('huvela.approvals.track.nobody_asked') }}
                </p>
                <ul
                  v-else
                  class="flex flex-col gap-2"
                >
                  <li
                    v-for="step in caseStage(stage)?.steps ?? []"
                    :key="step.id"
                    class="flex flex-wrap items-center justify-between gap-2"
                  >
                    <div class="flex flex-col">
                      <span class="font-medium">
                        {{ step.approver.name ?? someone }}
                      </span>
                      <span class="text-sm text-muted">
                        {{ t(`huvela.approvals.step_kinds.${step.kind}`) }}
                        <template v-if="step.seatKind === 'seat' && caseStage(stage)?.definition.approvers[step.seat]">
                          · {{ ruleText(caseStage(stage)!.definition.approvers[step.seat]!, t, profileNames) }}
                        </template>
                        <template v-if="step.dueOn">
                          · {{ t('huvela.approvals.panel.stages.due', { date: format.date(step.dueOn) }) }}
                        </template>
                      </span>
                    </div>
                    <div class="flex flex-wrap items-center gap-2">
                      <UBadge
                        v-if="step.overdue"
                        :label="trackCopy.overdue"
                        icon="i-lucide-alarm-clock"
                        color="error"
                        variant="outline"
                      />
                      <UBadge
                        :label="t(`huvela.approvals.step_states.${step.state}`)"
                        :color="STEP_COLORS[step.state]"
                        variant="subtle"
                      />
                    </div>
                  </li>
                </ul>
                <ul
                  v-if="decisionsOf(stage).length > 0"
                  class="flex flex-col gap-2 border-t border-default pt-3 text-sm"
                >
                  <li
                    v-for="decision in decisionsOf(stage)"
                    :key="decision.id"
                    class="flex flex-col gap-1"
                  >
                    <span>
                      <span class="font-medium">{{ decision.actor.name ?? someone }}</span>
                      · {{ t(`huvela.approvals.outcomes.${decision.outcome}`) }}
                      <template v-if="decision.onBehalfOf">
                        · {{ t('huvela.approvals.panel.decisions.for', { name: decision.onBehalfOf.name ?? someone }) }}
                      </template>
                    </span>
                    <span
                      v-if="decision.comment"
                      class="text-muted"
                    >{{ decision.comment }}</span>
                  </li>
                </ul>
              </div>
            </UCard>
            <DecisionPanel
              v-if="isCaseStage(stage) && trail.viewer.decide"
              :trail="trail"
              @changed="(status) => emit('changed', status)"
            />
            <UCard v-if="isCaseStage(stage) && trail.viewer.reassign && trail.blocked">
              <div class="flex flex-col gap-4">
                <UFormField
                  name="personId"
                  :label="t('huvela.approvals.panel.reassign.person')"
                  :description="t('huvela.approvals.panel.reassign.person_help')"
                  required
                >
                  <USelectMenu
                    v-model="reassignTo"
                    v-model:search-term="searchText"
                    class="w-full"
                    value-key="value"
                    ignore-filter
                    :items="personItems"
                  />
                </UFormField>
                <UFormField
                  name="reason"
                  :label="t('huvela.approvals.panel.reassign.reason')"
                  required
                >
                  <UInput
                    v-model="reassignReason"
                    class="w-full"
                  />
                </UFormField>
                <ImansFormError :message="reassigning.message ?? null" />
                <div>
                  <UButton
                    :label="t('huvela.approvals.panel.reassign.action')"
                    icon="i-lucide-user-round-check"
                    color="primary"
                    :disabled="!reassignTo || !reassignReason.trim()"
                    :loading="reassigning.pending"
                    @click="reassign()"
                  />
                </div>
              </div>
            </UCard>
          </div>
        </template>
      </StageTrack>
    </section>

    <section class="flex flex-col gap-3">
      <ImansSectionHeader
        :title="t('huvela.approvals.panel.decisions.title')"
        :description="t('huvela.approvals.panel.decisions.description')"
      />
      <UCard v-if="trail.decisions.length === 0">
        <p class="text-sm text-muted">
          {{ t('huvela.approvals.panel.decisions.none') }}
        </p>
      </UCard>
      <UCard
        v-for="decision in trail.decisions"
        :key="decision.id"
      >
        <div class="flex flex-col gap-2">
          <div class="flex flex-wrap items-center justify-between gap-2">
            <span class="font-medium">
              {{ decision.actor.name ?? someone }}
            </span>
            <div class="flex flex-wrap gap-2">
              <UBadge
                v-if="decision.superseded"
                :label="t('huvela.approvals.panel.decisions.superseded')"
                color="neutral"
                variant="outline"
              />
              <UBadge
                :label="t(`huvela.approvals.outcomes.${decision.outcome}`)"
                :color="decision.outcome === 'approved' ? 'success' : decision.outcome === 'rejected' ? 'error' : 'warning'"
                variant="subtle"
              />
            </div>
          </div>
          <p class="text-sm text-muted">
            {{ t(`huvela.approvals.acted_as.${decision.actedAs}`) }}
            <template v-if="decision.onBehalfOf">
              · {{ t('huvela.approvals.panel.decisions.for', { name: decision.onBehalfOf.name ?? someone }) }}
            </template>
            · {{ t('huvela.approvals.panel.decisions.revision', { revision: decision.revision }) }}
            · <time :datetime="decision.decidedAt">{{ format.instant(decision.decidedAt) }}</time>
          </p>
          <p v-if="decision.comment">
            {{ decision.comment }}
          </p>
        </div>
      </UCard>
    </section>
  </div>
</template>

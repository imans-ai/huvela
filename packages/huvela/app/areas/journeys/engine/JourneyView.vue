<script setup lang="ts">
/**
 * One Journey ("Pages and navigation" `/huvela/journeys/[id]`): its Phases as a track, its Tasks as
 * lanes per owner on a day ruler around the primary Reference Date (ten days before to ninety
 * after), and the Task list beneath it as the twin (the phone reads the list). Each Task shows its
 * owners, due day (and the first one it had), class, state, Waiver, the state of its Journey Action
 * and what a cancellation answered; it is completed on its own Task page.
 *
 * HR releases a proposed Journey, moves a Reference Date (with the dry run first), binds a Journey
 * Role, adds a Task, waives an item and cancels; nothing here changes a fact (ADR 0080).
 */
import { computed, ref } from 'vue';
import { useTimeFormat } from '../../../kernel/time';
import { type Lane, LaneTimeline, type Stage, StageTrack, useLaneTimelineCopy, useStageTrackCopy } from '../../../kernel/visual';
import JourneyCancelForm from './JourneyCancelForm.vue';
import JourneyDatesForm from './JourneyDatesForm.vue';
import JourneyRoleForm from './JourneyRoleForm.vue';
import JourneyTaskForm from './JourneyTaskForm.vue';
import JourneyWaiveForm from './JourneyWaiveForm.vue';
import { useJourneyCommands } from './queries';
import { itemsByLane, phaseStates, plusDays, rulerOf } from './shapes';
import type { JourneyItem, JourneyView } from './types';

const props = defineProps<{ journey: JourneyView }>();
const emit = defineEmits<{ changed: [] }>();

const { t } = useI18n();
const format = useTimeFormat();
const confirm = useImansConfirm();
const commands = useJourneyCommands();
const stageCopy = useStageTrackCopy(() => t('huvela.journeys.engine.view.phases'));
const laneCopy = useLaneTimelineCopy(() => t('huvela.journeys.engine.view.ruler'));

const datesOpen = ref(false);
const cancelOpen = ref(false);
const roleOpen = ref(false);
const taskOpen = ref(false);
const waiveOpen = ref(false);
const waiving = ref<JourneyItem | null>(null);
const releaseMessage = ref<string | null>(null);

const running = computed(() => props.journey.state === 'open' || props.journey.state === 'proposed');
const titleOf = (item: { title: string; titleKey: string | null }) => (item.titleKey ? t(item.titleKey) : item.title);
const phaseTitle = (key: string) => {
  const phase = props.journey.phases.find(item => item.key === key);
  return phase ? (phase.titleKey ? t(phase.titleKey) : phase.title) : key;
};
const ownersText = (item: JourneyItem) => item.owners.map(owner => owner.name ?? t('huvela.journeys.engine.hidden_name')).join(', ') || t('huvela.journeys.engine.view.no_owner');
const roleName = (role: string) => (role === 'subject' ? t('huvela.journeys.engine.roles.subject') : role);

const stages = computed<Stage[]>(() => phaseStates(props.journey).map(entry => ({
  id: entry.phase.key,
  label: entry.phase.titleKey ? t(entry.phase.titleKey) : entry.phase.title,
  state: entry.state,
  overdue: entry.overdue > 0,
  stateLabel: entry.open > 0 ? t('huvela.journeys.engine.view.open_tasks', { count: entry.open }, entry.open) : null,
})));

const ruler = computed(() => rulerOf(props.journey));
const lanes = computed<Lane[]>(() => itemsByLane(props.journey.items).map(({ lane, items }) => {
  const first = items[0]!;
  return {
    id: lane,
    label: first.ownerRole ? roleName(first.ownerRole) : ownersText(first),
    segments: [],
    markers: items.filter(item => item.dueOn !== null).map(item => ({
      id: item.key,
      on: item.dueOn!,
      label: titleOf(item),
      details: [
        t(`huvela.journeys.engine.task_states.${item.taskState}`),
        ...(item.originalDueOn ? [t('huvela.journeys.engine.view.was_due', { date: format.date(item.originalDueOn) })] : []),
        ...(item.overdue ? [t('huvela.journeys.engine.view.overdue')] : []),
      ],
      href: item.link,
    })),
  };
}));
const reference = computed(() => props.journey.referenceDates[props.journey.primaryReference] ?? null);
const bands = computed(() => (reference.value
  ? [{ id: 'reference', from: reference.value, to: plusDays(reference.value, 1), label: t(`huvela.journeys.engine.reference_dates.${props.journey.primaryReference}`) }]
  : []));

const byPhase = computed(() => props.journey.phases.map(phase => ({ phase, items: props.journey.items.filter(item => item.phase === phase.key) }))
  .filter(group => group.items.length > 0));

function stateColor(item: JourneyItem): 'success' | 'warning' | 'neutral' | 'info' {
  if (item.taskState === 'done') return 'success';
  if (item.overdue) return 'warning';
  if (item.taskState === 'open') return 'info';
  return 'neutral';
}

function openWaive(item: JourneyItem): void {
  waiving.value = item;
  waiveOpen.value = true;
}

async function release(): Promise<void> {
  const ok = await confirm({ title: t('huvela.journeys.engine.release.title'), description: t('huvela.journeys.engine.release.description'), confirmLabel: t('huvela.journeys.engine.release.submit') });
  if (!ok) return;
  releaseMessage.value = null;
  const done = await commands.release.run({ journeyId: props.journey.id }, { expectedVersion: props.journey.version });
  if (!done) {
    releaseMessage.value = commands.release.message ?? null;
    return;
  }
  emit('changed');
}
</script>

<template>
  <div class="flex flex-col gap-6">
    <section class="flex flex-col gap-3">
      <div class="flex flex-wrap items-center gap-2">
        <UBadge
          :label="t(`huvela.journeys.engine.kinds.${journey.kind}`)"
          color="neutral"
          variant="outline"
        />
        <UBadge
          :label="t(`huvela.journeys.engine.states.${journey.state}`)"
          :color="journey.state === 'open' ? 'info' : journey.state === 'completed' ? 'success' : 'neutral'"
          variant="subtle"
        />
        <UBadge
          v-if="journey.needsTemplate"
          icon="i-lucide-file-question"
          color="warning"
          variant="outline"
          :label="t('huvela.journeys.engine.findings.needs_template')"
        />
        <span class="text-sm text-muted">
          {{ journey.template ? t('huvela.journeys.engine.view.template', { name: journey.template.name, number: journey.template.number }) : t('huvela.journeys.engine.view.pack_only') }}
        </span>
      </div>
      <dl class="grid grid-cols-1 gap-2 text-sm @3xl:grid-cols-3">
        <div
          v-for="(date, name) in journey.referenceDates"
          :key="name"
          class="flex flex-col"
        >
          <dt class="text-muted">
            {{ t(`huvela.journeys.engine.reference_dates.${name}`) }}
          </dt>
          <dd class="text-highlighted">
            {{ format.date(date) }}
            <span
              v-if="journey.originalReferenceDates[name] && journey.originalReferenceDates[name] !== date"
              class="text-muted"
            >· {{ t('huvela.journeys.engine.dates.original', { date: format.date(journey.originalReferenceDates[name]!) }) }}</span>
          </dd>
        </div>
        <div class="flex flex-col">
          <dt class="text-muted">
            {{ t('huvela.journeys.engine.view.progress') }}
          </dt>
          <dd class="text-highlighted">
            {{ t('huvela.journeys.engine.progress', { done: journey.progress.done, total: journey.progress.total }) }}
          </dd>
        </div>
      </dl>
      <p
        v-if="journey.cancelReason"
        class="text-sm text-muted"
      >
        {{ t('huvela.journeys.engine.view.cancel_reason', { reason: journey.cancelReason }) }}
      </p>
      <div
        v-if="journey.may.manage && running"
        class="flex flex-wrap gap-2"
      >
        <UButton
          v-if="journey.state === 'proposed'"
          :label="t('huvela.journeys.engine.release.submit')"
          icon="i-lucide-send"
          :loading="commands.release.pending"
          @click="release"
        />
        <UButton
          :label="t('huvela.journeys.engine.dates.title')"
          icon="i-lucide-calendar-sync"
          color="neutral"
          variant="outline"
          @click="datesOpen = true"
        />
        <UButton
          v-if="journey.state === 'open'"
          :label="t('huvela.journeys.engine.add_task.title')"
          icon="i-lucide-list-plus"
          color="neutral"
          variant="outline"
          @click="taskOpen = true"
        />
        <UButton
          :label="t('huvela.journeys.engine.roles.title')"
          icon="i-lucide-user-round-plus"
          color="neutral"
          variant="outline"
          @click="roleOpen = true"
        />
        <UButton
          :label="t('huvela.journeys.engine.cancel.title')"
          icon="i-lucide-circle-x"
          color="error"
          variant="outline"
          @click="cancelOpen = true"
        />
      </div>
      <ImansFormError :message="releaseMessage" />
    </section>

    <StageTrack
      :stages="stages"
      :copy="stageCopy"
    />

    <section
      v-if="journey.roles.length > 0"
      class="flex flex-col gap-2"
    >
      <ImansSectionHeader :title="t('huvela.journeys.engine.view.roles')" />
      <ul
        role="list"
        class="flex flex-wrap gap-2"
      >
        <li
          v-for="role in journey.roles"
          :key="role.role"
        >
          <UBadge
            color="neutral"
            variant="outline"
            :label="`${roleName(role.role)}: ${role.name ?? t('huvela.journeys.engine.hidden_name')}`"
          />
        </li>
      </ul>
    </section>

    <section class="hidden flex-col gap-2 @3xl:flex">
      <ImansSectionHeader :title="t('huvela.journeys.engine.view.ruler')" />
      <LaneTimeline
        :lanes="lanes"
        :bands="bands"
        scale="week"
        :range="ruler"
        :copy="laneCopy"
      />
    </section>

    <section class="flex flex-col gap-4">
      <ImansSectionHeader :title="t('huvela.journeys.engine.view.tasks')" />
      <div
        v-for="group in byPhase"
        :key="group.phase.key"
        class="flex flex-col gap-2"
      >
        <h3 class="text-sm font-medium text-highlighted">
          {{ phaseTitle(group.phase.key) }}
        </h3>
        <ul
          role="list"
          class="flex flex-col divide-y divide-default rounded-md border border-default"
        >
          <li
            v-for="item in group.items"
            :key="item.key"
            class="flex min-h-16 flex-col gap-2 p-3 @3xl:flex-row @3xl:items-center @3xl:justify-between"
          >
            <div class="flex flex-col gap-1">
              <div class="flex flex-wrap items-center gap-2">
                <NuxtLink
                  :to="item.link"
                  class="font-medium text-highlighted hover:underline"
                >
                  {{ titleOf(item) }}
                </NuxtLink>
                <UBadge
                  :label="t(`huvela.journeys.engine.task_states.${item.taskState}`)"
                  :color="stateColor(item)"
                  variant="subtle"
                />
                <UBadge
                  v-if="item.class === 'statutory'"
                  icon="i-lucide-scale"
                  :label="t('huvela.journeys.engine.classes.statutory')"
                  color="info"
                  variant="outline"
                />
                <UBadge
                  v-if="item.origin !== 'template'"
                  :label="t(`huvela.journeys.engine.origins.${item.origin}`)"
                  color="neutral"
                  variant="outline"
                />
                <UBadge
                  v-if="item.applicability === 'unresolved'"
                  icon="i-lucide-circle-help"
                  :label="t('huvela.journeys.engine.findings.applicability_unresolved')"
                  color="warning"
                  variant="outline"
                />
                <UBadge
                  v-if="item.actionStatus === 'unsupported'"
                  icon="i-lucide-plug-zap"
                  :label="t('huvela.journeys.engine.view.action_unsupported')"
                  color="neutral"
                  variant="outline"
                />
                <UBadge
                  v-else-if="item.actionStatus === 'blocked'"
                  icon="i-lucide-octagon-x"
                  :label="t('huvela.journeys.engine.view.action_blocked')"
                  color="warning"
                  variant="outline"
                />
              </div>
              <span class="text-sm text-muted">
                {{ item.ownerRole ? `${roleName(item.ownerRole)} · ` : '' }}{{ ownersText(item) }}
                <template v-if="item.dueOn">
                  · {{ t('huvela.journeys.engine.view.due', { date: format.date(item.dueOn) }) }}
                </template>
                <template v-if="item.originalDueOn">
                  · {{ t('huvela.journeys.engine.view.was_due', { date: format.date(item.originalDueOn) }) }}
                </template>
              </span>
              <span
                v-if="item.overdue"
                class="text-sm text-warning"
              >{{ t('huvela.journeys.engine.view.overdue') }}</span>
              <span
                v-if="item.waiverReasonClass"
                class="text-sm text-muted"
              >{{ t('huvela.journeys.engine.view.waived', { reason: t(`huvela.journeys.engine.waiver_classes.${item.waiverReasonClass}`), note: item.waiverNote ?? '' }) }}</span>
              <span
                v-if="item.reversalOutcome"
                class="text-sm text-muted"
              >{{ t(`huvela.journeys.engine.reversal.${item.reversalOutcome}`) }}</span>
            </div>
            <UButton
              v-if="journey.may.waive && journey.state === 'open' && item.taskState === 'open' && item.waiver !== 'never'"
              :label="t('huvela.journeys.engine.waive.title')"
              color="neutral"
              variant="outline"
              @click="openWaive(item)"
            />
          </li>
        </ul>
      </div>
    </section>

    <section
      v-if="journey.explanations.items.some((entry) => entry.outcome !== 'included')"
      class="flex flex-col gap-2"
    >
      <ImansSectionHeader
        :title="t('huvela.journeys.engine.view.explanations')"
        :description="t('huvela.journeys.engine.view.explanations_help')"
      />
      <ul
        role="list"
        class="flex flex-col gap-1 text-sm"
      >
        <li
          v-for="entry in journey.explanations.items.filter((value) => value.outcome !== 'included')"
          :key="entry.key"
        >
          <span class="text-highlighted">{{ titleOf(entry) }}</span>
          · {{ t(`huvela.journeys.engine.outcomes.${entry.outcome}`) }}
          <template v-if="entry.predicates.length > 0">
            ({{ entry.predicates.map((kind) => t(`huvela.journeys.engine.predicates.${kind}`)).join(', ') }})
          </template>
        </li>
      </ul>
    </section>

    <JourneyDatesForm
      v-model:open="datesOpen"
      :journey="journey"
      @saved="emit('changed')"
    />
    <JourneyCancelForm
      v-model:open="cancelOpen"
      :journey="journey"
      @saved="emit('changed')"
    />
    <JourneyRoleForm
      v-model:open="roleOpen"
      :journey="journey"
      @saved="emit('changed')"
    />
    <JourneyTaskForm
      v-model:open="taskOpen"
      :journey="journey"
      @saved="emit('changed')"
    />
    <JourneyWaiveForm
      v-model:open="waiveOpen"
      :journey="journey"
      :item="waiving"
      @saved="emit('changed')"
    />
  </div>
</template>

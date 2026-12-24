<script setup lang="ts">
/**
 * One Development Plan as the viewer's role sees it: title, state, target date, progress in words
 * ("4 of 7 done, 2 overdue", no percentage), each objective with the actions that serve it, and the
 * commands the viewer may use (edit, accept, activate, complete, cancel, record progress). A
 * competency objective shows the target level and the level assessed now; a contributed action
 * shows its derived status. State is a label with an icon, never colour alone. Phone: one column of
 * rows of at least 64px; forms are full-width slideovers.
 *
 * @example
 * <PlanCard :plan="plan" @changed="refresh" />
 */
import { computed, ref } from 'vue';
import { useTimeFormat } from '../../../kernel/time';
import ActionForm from './ActionForm.vue';
import { groupByObjective, textIn } from './model';
import ObjectiveForm from './ObjectiveForm.vue';
import ProgressForm from './ProgressForm.vue';
import { usePlanCommands } from './queries';
import type { ActionState, ActionView, ObjectiveView, PlanState, PlanView } from './types';

const props = defineProps<{ plan: PlanView }>();
const emit = defineEmits<{ changed: [] }>();

const { t, locale } = useI18n();
const format = useTimeFormat();
const toast = useToast();
const confirm = useImansConfirm();
const commands = usePlanCommands(() => props.plan.id);
const error = ref<string | null>(null);

const editingObjective = ref<ObjectiveView | null>(null);
const objectiveOpen = ref(false);
const editingAction = ref<ActionView | null>(null);
const actionOpen = ref(false);
const progressAction = ref<ActionView | null>(null);
const progressOpen = ref(false);

const groups = computed(() => groupByObjective(props.plan.objectives, props.plan.actions));

const STATE_ICONS: Record<PlanState, string> = {
  draft: 'i-lucide-file-pen',
  active: 'i-lucide-trending-up',
  completed: 'i-lucide-circle-check',
  cancelled: 'i-lucide-circle-slash',
};
const STATE_COLORS: Record<PlanState, 'neutral' | 'info' | 'success' | 'warning'> = {
  draft: 'warning',
  active: 'info',
  completed: 'success',
  cancelled: 'neutral',
};
const ACTION_ICONS: Record<ActionState, string> = {
  not_started: 'i-lucide-circle',
  in_progress: 'i-lucide-circle-dot',
  done: 'i-lucide-circle-check',
  cancelled: 'i-lucide-circle-slash',
};

function objectiveTitle(objective: ObjectiveView): string {
  if (objective.competency) return textIn(objective.competency.name, locale.value) || t('huvela.performance.development.objective.unknown_competency');
  if (objective.reference) {
    if (!objective.reference.available) return t('huvela.performance.development.objective.unavailable');
    return objective.reference.label ?? (objective.reference.labelKey ? t(objective.reference.labelKey) : objective.reference.id);
  }
  return objective.text ?? '';
}

function objectiveDetail(objective: ObjectiveView): string | null {
  if (!objective.competency) return objective.kind === 'reference' ? objective.text : null;
  const target = t('huvela.performance.development.objective.target', { level: objective.competency.targetLevel });
  const current = objective.competency.currentLevel
    ? t('huvela.performance.development.objective.current', { level: objective.competency.currentLevel.level })
    : t('huvela.performance.development.objective.not_assessed');
  return `${target} · ${current}`;
}

function actionKind(action: ActionView): string {
  return action.kindLabelKey ? t(action.kindLabelKey) : t(`huvela.performance.development.action_kinds.${action.kind}`);
}

function ownerLabel(action: ActionView): string {
  const name = action.owner.displayName ?? t('huvela.performance.development.owners.nobody');
  if (action.owner.kind === 'manager') return t('huvela.performance.development.owners.manager_named', { name });
  if (action.owner.kind === 'mentor') return t('huvela.performance.development.owners.mentor_named', { name });
  return name;
}

function addObjective(): void {
  editingObjective.value = null;
  objectiveOpen.value = true;
}

function editObjective(objective: ObjectiveView): void {
  editingObjective.value = objective;
  objectiveOpen.value = true;
}

function addAction(): void {
  editingAction.value = null;
  actionOpen.value = true;
}

function editAction(action: ActionView): void {
  editingAction.value = action;
  actionOpen.value = true;
}

function recordProgress(action: ActionView): void {
  progressAction.value = action;
  progressOpen.value = true;
}

async function act(command: 'accept' | 'activate' | 'complete' | 'cancel'): Promise<void> {
  error.value = null;
  if (command !== 'accept') {
    const confirmed = await confirm({
      title: t(`huvela.performance.development.confirm.${command}.title`),
      description: t(`huvela.performance.development.confirm.${command}.description`, { title: props.plan.title }),
      confirmLabel: t(`huvela.performance.development.confirm.${command}.label`),
    });
    if (!confirmed) return;
  }
  const done = await commands[command].run({}, { expectedVersion: props.plan.version });
  if (!done) {
    error.value = commands[command].message ?? null;
    return;
  }
  toast.add({ title: t(`huvela.performance.development.toasts.${command}`), color: 'success' });
  emit('changed');
}
</script>

<template>
  <article
    class="flex flex-col gap-4 rounded-md border border-default bg-default p-4"
    :aria-labelledby="`plan-${plan.id}`"
  >
    <header class="flex flex-col gap-2">
      <div class="flex flex-wrap items-start justify-between gap-3">
        <h3
          :id="`plan-${plan.id}`"
          class="min-w-0 flex-1 font-heading text-lg font-semibold text-highlighted"
        >
          {{ plan.title }}
        </h3>
        <UBadge
          :color="STATE_COLORS[plan.state]"
          variant="subtle"
          :icon="STATE_ICONS[plan.state]"
          :label="t(`huvela.performance.development.states.${plan.state}`)"
        />
      </div>
      <p class="text-sm text-muted">
        {{ t('huvela.performance.development.plan.progress', { done: plan.progress.done, total: plan.progress.total }, plan.progress.total) }}<template v-if="plan.progress.overdue > 0">
          · {{ t('huvela.performance.development.plan.overdue', { count: plan.progress.overdue }, plan.progress.overdue) }}
        </template><template v-if="plan.targetOn">
          · {{ t('huvela.performance.development.plan.target', { date: format.date(plan.targetOn) }) }}
        </template>
      </p>
      <p
        v-if="plan.state === 'draft'"
        class="text-sm text-muted"
      >
        {{ t('huvela.performance.development.plan.drafted_by', { name: plan.drafter.displayName ?? '—' }) }}
      </p>
      <p
        v-if="plan.notSeenByPerson"
        class="flex items-center gap-2 text-sm text-muted"
      >
        <UIcon
          name="i-lucide-eye-off"
          class="size-4 shrink-0"
          aria-hidden="true"
        />
        {{ t('huvela.performance.development.plan.not_seen', { name: plan.person.displayName ?? '—' }) }}
      </p>
      <p
        v-if="plan.cancelReason === 'relationship_ended'"
        class="text-sm text-muted"
      >
        {{ t('huvela.performance.development.plan.relationship_ended') }}
      </p>
    </header>

    <div
      v-if="plan.can.accept || plan.can.activate || plan.can.edit || plan.can.complete || plan.can.cancel"
      class="flex flex-wrap gap-2"
    >
      <UButton
        v-if="plan.can.accept"
        icon="i-lucide-check"
        :loading="commands.accept.pending"
        :label="t('huvela.performance.development.plan.accept')"
        @click="act('accept')"
      />
      <UButton
        v-if="plan.can.activate"
        icon="i-lucide-play"
        :loading="commands.activate.pending"
        :label="t('huvela.performance.development.plan.activate')"
        @click="act('activate')"
      />
      <UButton
        v-if="plan.can.edit"
        icon="i-lucide-target"
        color="neutral"
        variant="outline"
        :label="t('huvela.performance.development.plan.add_objective')"
        @click="addObjective"
      />
      <UButton
        v-if="plan.can.edit"
        icon="i-lucide-list-plus"
        color="neutral"
        variant="outline"
        :label="t('huvela.performance.development.plan.add_action')"
        @click="addAction"
      />
      <slot name="actions" />
      <UButton
        v-if="plan.can.complete"
        icon="i-lucide-flag"
        color="neutral"
        variant="outline"
        :label="t('huvela.performance.development.plan.complete')"
        @click="act('complete')"
      />
      <UButton
        v-if="plan.can.cancel"
        icon="i-lucide-x"
        color="neutral"
        variant="ghost"
        :label="t('huvela.performance.development.plan.cancel')"
        @click="act('cancel')"
      />
    </div>
    <ImansFormError :message="error" />

    <p
      v-if="groups.length === 0"
      class="text-sm text-muted"
    >
      {{ t('huvela.performance.development.plan.empty') }}
    </p>
    <section
      v-for="group in groups"
      :key="group.objective?.id ?? 'loose'"
      class="flex flex-col gap-2"
    >
      <div class="flex flex-wrap items-start justify-between gap-2">
        <div class="min-w-0 flex-1">
          <h4 class="font-heading text-base font-medium text-highlighted">
            {{ group.objective ? objectiveTitle(group.objective) : t('huvela.performance.development.plan.other_actions') }}
          </h4>
          <p
            v-if="group.objective && objectiveDetail(group.objective)"
            class="text-sm text-muted"
          >
            {{ objectiveDetail(group.objective) }}
          </p>
          <p
            v-if="group.objective?.fromResult"
            class="text-sm text-muted"
          >
            {{ t('huvela.performance.development.objective.from_result') }}
          </p>
        </div>
        <UBadge
          v-if="group.objective"
          color="neutral"
          variant="outline"
          :label="t(`huvela.performance.development.objective_states.${group.objective.state}`)"
        />
        <UButton
          v-if="group.objective && plan.can.edit"
          icon="i-lucide-pencil"
          color="neutral"
          variant="ghost"
          :aria-label="t('huvela.performance.development.objective.edit_title')"
          @click="editObjective(group.objective)"
        />
      </div>
      <ul
        v-if="group.actions.length > 0"
        role="list"
        class="flex flex-col gap-2"
      >
        <li
          v-for="action in group.actions"
          :key="action.id"
          class="flex min-h-16 flex-col gap-2 rounded-md border border-default p-3 @3xl:flex-row @3xl:items-center"
        >
          <UIcon
            :name="ACTION_ICONS[action.state]"
            class="hidden size-5 shrink-0 text-dimmed @3xl:block"
            aria-hidden="true"
          />
          <div class="min-w-0 flex-1">
            <p class="text-base text-highlighted">
              {{ action.title }}
            </p>
            <p class="text-sm text-muted">
              {{ actionKind(action) }} · {{ t(`huvela.performance.development.action_states.${action.state}`) }} · {{ ownerLabel(action) }}<template v-if="action.dueOn">
                · {{ t('huvela.performance.development.action.due_on', { date: format.date(action.dueOn) }) }}
              </template>
            </p>
            <p
              v-if="action.derived"
              class="text-sm text-muted"
            >
              {{ t('huvela.performance.development.action.derived') }}
            </p>
            <ULink
              v-if="action.ref?.href || action.link"
              :to="action.ref?.href ?? action.link ?? undefined"
              class="text-sm"
              :target="action.ref?.href ? undefined : '_blank'"
            >
              {{ action.ref?.label ?? t('huvela.performance.development.action.open_link') }}
            </ULink>
          </div>
          <div class="flex flex-wrap items-center gap-2">
            <UBadge
              v-if="action.overdue"
              color="warning"
              variant="subtle"
              icon="i-lucide-clock-alert"
              :label="t('huvela.performance.development.action.overdue')"
            />
            <UButton
              v-if="action.progress"
              icon="i-lucide-check-check"
              color="neutral"
              variant="outline"
              :label="t('huvela.performance.development.action.record')"
              @click="recordProgress(action)"
            />
            <UButton
              v-if="plan.can.edit && action.state !== 'cancelled'"
              icon="i-lucide-pencil"
              color="neutral"
              variant="ghost"
              :aria-label="t('huvela.performance.development.action.edit_title')"
              @click="editAction(action)"
            />
          </div>
        </li>
      </ul>
    </section>

    <ObjectiveForm
      v-model:open="objectiveOpen"
      :plan-id="plan.id"
      :objective="editingObjective"
      @saved="emit('changed')"
    />
    <ActionForm
      v-model:open="actionOpen"
      :plan="plan"
      :action="editingAction"
      @saved="emit('changed')"
    />
    <ProgressForm
      v-if="progressAction"
      v-model:open="progressOpen"
      :action="progressAction"
      @saved="emit('changed')"
    />
  </article>
</template>

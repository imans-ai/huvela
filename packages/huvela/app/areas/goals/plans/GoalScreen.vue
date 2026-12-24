<script setup lang="ts">
/**
 * The shared detail of one goal (one implementation behind the For me and the Talent routes), in
 * the projection the viewer gets. It shows the definition, who owns it and who is Accountable, the
 * declared status, each Key Result with its start, target and progress (or "not measured", never 0
 * %), the Contributors, and what the viewer may do: edit, activate where the cycle asks for no
 * approval, change who sees it, cancel; and the Goal Updates with their form (the `updates` group).
 * A colleague sees the definition and progress only. No score, no rank.
 */
import { computed, ref } from 'vue';
import { HuvelaRegion } from '../../../kernel/screens';
import { useTimeFormat } from '../../../kernel/time';
import { GoalClosing } from '../closing';
import AudienceForm from './AudienceForm.vue';
import { GoalUpdates } from '../updates';
import GoalFollowUp from './GoalFollowUp.vue';
import CancelGoalForm from './CancelGoalForm.vue';
import GoalForm from './GoalForm.vue';
import { type GoalDetail, type KeyResultView, formatMeasure, lineProgressPercent, progressPercent } from './model';
import { useGoal, useGoalActions, usePlanActions } from './queries';

const props = defineProps<{ goalId: string }>();

const { t, locale } = useI18n();
const format = useTimeFormat();
const toast = useToast();
const confirm = useImansConfirm();
const goal = useGoal(() => props.goalId);
const actions = useGoalActions(() => props.goalId);
const editOpen = ref(false);
const cancelOpen = ref(false);
const audienceOpen = ref(false);
const disagreement = ref('');
const planActions = usePlanActions(() => goal.data?.plan?.id ?? '');

const owner = (item: GoalDetail) => (item.owner.kind === 'organization' ? t('huvela.goals.plans.owner.organization') : item.owner.label ?? t('huvela.goals.plans.owner.hidden'));
const measure = (line: KeyResultView, value: string | null) => formatMeasure(value, line, locale.value);
const anyAction = computed(() => {
  const can = goal.data?.can;
  return Boolean(can && (can.edit || can.activate || can.cancel || can.manageAudience));
});

function target(line: KeyResultView): string {
  if (line.kind === 'binary') return t('huvela.goals.plans.target.binary');
  if (line.kind === 'milestone') return t('huvela.goals.plans.target.milestones', { count: line.milestones.length }, line.milestones.length);
  if (line.direction === 'maintain') {
    if (line.bound === 'within') return t('huvela.goals.plans.target.within', { lower: measure(line, line.lowerValue), upper: measure(line, line.upperValue) });
    if (line.bound === 'at_most') return t('huvela.goals.plans.target.at_most', { value: measure(line, line.upperValue) });
    return t('huvela.goals.plans.target.at_least', { value: measure(line, line.lowerValue) });
  }
  return t('huvela.goals.plans.target.from_to', { from: measure(line, line.startValue), to: measure(line, line.targetValue) });
}

async function onActivate(item: GoalDetail): Promise<void> {
  const ok = await confirm({
    title: t('huvela.goals.plans.activate.title'),
    description: t('huvela.goals.plans.activate.description', { title: item.title }),
    confirmLabel: t('huvela.goals.plans.activate.submit'),
  });
  if (!ok) return;
  const done = await actions.activate.run({}, { expectedVersion: item.version });
  if (done) {
    toast.add({ title: t('huvela.goals.plans.activate.done'), color: 'success' });
    await goal.refresh();
  }
  else {
    toast.add({ title: actions.activate.message ?? '', color: 'error' });
  }
}

async function onPlanAction(item: GoalDetail, action: 'submit' | 'withdraw'): Promise<void> {
  if (!item.plan) return;
  const label = t(`huvela.goals.plans.lifecycle.${action}`);
  if (!(await confirm({ title: label, description: t('huvela.goals.plans.lifecycle.plan_notice'), confirmLabel: label }))) return;
  const command = planActions[action];
  if (await command.run({}, { expectedVersion: item.plan.version })) await goal.refresh();
  else toast.add({ title: command.message ?? '', color: 'error' });
}

async function onAcknowledge(item: GoalDetail): Promise<void> {
  if (await actions.acknowledge.run({ disagreement: disagreement.value }, { expectedVersion: item.version })) {
    disagreement.value = '';
    await goal.refresh();
  }
  else toast.add({ title: actions.acknowledge.message ?? '', color: 'error' });
}
</script>

<template>
  <HuvelaRegion
    :query="goal"
    :not-found="{ icon: 'i-lucide-target', title: t('huvela.goals.plans.not_found.title'), description: t('huvela.goals.plans.not_found.description') }"
  >
    <template #default="{ data }">
      <div class="flex flex-col gap-8">
        <div class="flex flex-col gap-3 @3xl:flex-row @3xl:items-start @3xl:justify-between">
          <div class="flex flex-col gap-2">
            <ImansSectionHeader
              :title="data.title"
              :level="2"
            />
            <span class="text-sm text-muted">{{ owner(data) }} · {{ data.cycle.name }}</span>
            <div class="flex flex-wrap items-center gap-2">
              <UBadge
                :label="t(`huvela.goals.plans.states.${data.state}`)"
                color="neutral"
                variant="outline"
              />
              <UBadge
                v-if="data.status"
                :label="t(`huvela.goals.plans.statuses.${data.status}`)"
                color="neutral"
                variant="subtle"
              />
              <UBadge
                :label="t(`huvela.goals.plans.visibility.${data.visibility}`)"
                :icon="data.visibility === 'organization' ? 'i-lucide-globe' : 'i-lucide-lock'"
                color="neutral"
                variant="subtle"
              />
              <UBadge
                v-if="data.ambition === 'aspirational'"
                :label="t('huvela.goals.plans.ambition.aspirational')"
                icon="i-lucide-sparkles"
                color="neutral"
                variant="subtle"
              />
            </div>
          </div>
          <div
            v-if="anyAction"
            class="flex flex-wrap gap-2"
          >
            <UButton
              v-if="data.can.activate"
              :label="t('huvela.goals.plans.activate.submit')"
              icon="i-lucide-play"
              color="primary"
              :loading="actions.activate.pending"
              @click="onActivate(data)"
            />
            <UButton
              v-if="data.can.edit"
              :label="t('huvela.goals.plans.edit')"
              icon="i-lucide-pencil"
              color="neutral"
              variant="outline"
              @click="editOpen = true"
            />
            <UButton
              v-if="data.can.manageAudience"
              :label="t('huvela.goals.plans.audience.title')"
              icon="i-lucide-users"
              color="neutral"
              variant="outline"
              @click="audienceOpen = true"
            />
            <UButton
              v-if="data.can.cancel"
              :label="t('huvela.goals.plans.cancel.submit')"
              icon="i-lucide-circle-x"
              color="neutral"
              variant="ghost"
              @click="cancelOpen = true"
            />
          </div>
        </div>

        <UAlert
          v-if="data.view === 'colleague'"
          icon="i-lucide-eye"
          color="neutral"
          variant="subtle"
          :description="t('huvela.goals.plans.colleague_view')"
        />
        <UAlert
          v-if="data.state === 'cancelled'"
          icon="i-lucide-circle-x"
          color="neutral"
          variant="subtle"
          :title="t('huvela.goals.plans.cancelled_on', { date: data.cancelledOn ? format.date(data.cancelledOn) : '—' })"
          :description="data.cancelReason ?? undefined"
        />

        <p
          v-if="data.description"
          class="whitespace-pre-line"
        >
          {{ data.description }}
        </p>

        <section
          v-if="data.plan"
          class="flex flex-col items-start gap-3"
        >
          <ImansSectionHeader
            :title="t('huvela.goals.plans.approval_label')"
            :level="3"
          />
          <p class="text-sm text-muted">
            {{ t(`huvela.goals.plans.lifecycle.${data.plan.state}`) }}
          </p>
          <UButton
            v-if="data.plan.state === 'submitted'"
            :label="t('huvela.goals.plans.lifecycle.withdraw')"
            :loading="planActions.withdraw.pending"
            @click="onPlanAction(data, 'withdraw')"
          />
          <UButton
            v-else-if="data.state === 'draft' || data.state === 'proposed'"
            :label="t('huvela.goals.plans.lifecycle.submit')"
            :loading="planActions.submit.pending"
            @click="onPlanAction(data, 'submit')"
          />
        </section>

        <section
          v-if="data.acknowledgement"
          class="flex flex-col items-start gap-3"
        >
          <ImansSectionHeader
            :title="t('huvela.goals.plans.lifecycle.acknowledgement')"
            :level="3"
          />
          <template v-if="data.acknowledgement.canAcknowledge">
            <p>{{ t('huvela.goals.plans.lifecycle.acknowledgement_notice') }}</p>
            <UFormField :label="t('huvela.goals.plans.lifecycle.disagreement')">
              <UTextarea
                v-model="disagreement"
                :maxlength="1000"
                class="w-full"
              />
            </UFormField>
            <UButton
              :label="t('huvela.goals.plans.lifecycle.acknowledge')"
              :loading="actions.acknowledge.pending"
              @click="onAcknowledge(data)"
            />
          </template>
          <p v-else-if="data.acknowledgement.at">
            {{ t('huvela.goals.plans.lifecycle.acknowledged') }}
          </p>
          <p v-if="data.acknowledgement.disagreement">
            {{ data.acknowledgement.disagreement }}
          </p>
        </section>

        <section
          v-if="data.baseline"
          class="flex flex-col gap-3"
        >
          <ImansSectionHeader
            :title="t('huvela.goals.plans.lifecycle.baseline', { date: format.date(data.baseline.capturedOn) })"
            :level="3"
          />
          <p>{{ data.baseline.definition.title }}</p>
          <p v-if="data.baseline.definition.description">
            {{ data.baseline.definition.description }}
          </p>
          <ul class="flex flex-col gap-2">
            <li
              v-for="revision in data.revisions"
              :key="revision.id"
              class="min-h-16"
            >
              {{ format.date(revision.effectiveOn) }} · {{ t(`huvela.goals.plans.lifecycle.${revision.kind}`) }} — {{ revision.reason }}
            </li>
          </ul>
        </section>

        <section class="flex flex-col gap-3">
          <ImansSectionHeader
            :title="t('huvela.goals.plans.progress')"
            :level="3"
          />
          <div
            v-if="progressPercent(data) !== null"
            class="flex flex-col gap-1"
          >
            <UProgress
              :model-value="progressPercent(data)"
              :aria-label="t('huvela.goals.plans.progress')"
            />
            <span class="text-sm text-muted">{{ t('huvela.goals.plans.progress_line', { percent: progressPercent(data), coverage: Math.round((data.progress?.coverage ?? 0) * 100) }) }}</span>
          </div>
          <p
            v-else-if="data.progress !== null"
            class="text-sm text-muted"
          >
            {{ data.hasKeyResults ? t('huvela.goals.plans.not_measured_yet') : t('huvela.goals.plans.not_measured') }}
          </p>
          <p
            v-else
            class="text-sm text-muted"
          >
            {{ t('huvela.goals.plans.progress_hidden') }}
          </p>
        </section>

        <section
          v-if="data.keyResults.length > 0"
          class="flex flex-col gap-3"
        >
          <ImansSectionHeader
            :title="t('huvela.goals.plans.form.key_results')"
            :level="3"
          />
          <ul class="flex flex-col gap-2">
            <li
              v-for="line in data.keyResults"
              :key="line.id"
              class="flex min-h-16 flex-col gap-2 rounded-md border border-default p-4"
            >
              <div class="flex flex-col gap-1 @3xl:flex-row @3xl:items-start @3xl:justify-between">
                <span class="font-medium text-highlighted">{{ line.title }}</span>
                <span class="text-sm text-muted">{{ t(`huvela.goals.plans.kinds.${line.kind}`) }} · {{ target(line) }}</span>
              </div>
              <ul
                v-if="line.kind === 'milestone'"
                class="flex flex-col gap-1 text-sm"
              >
                <li
                  v-for="item in line.milestones"
                  :key="item.id"
                  class="flex items-center gap-2"
                >
                  <UIcon
                    name="i-lucide-circle"
                    class="size-4 text-muted"
                  />
                  {{ item.title }}
                </li>
              </ul>
              <template v-if="line.measure">
                <div
                  v-if="lineProgressPercent(line) !== null"
                  class="flex flex-col gap-1"
                >
                  <UProgress
                    :model-value="lineProgressPercent(line)"
                    :aria-label="t('huvela.goals.plans.line_progress', { title: line.title })"
                  />
                  <span class="text-sm text-muted">
                    {{ t('huvela.goals.plans.current', { value: measure(line, line.measure.current) }) }}
                    <template v-if="line.measure.pace">· {{ t(`huvela.goals.plans.pace.${line.measure.pace}`) }}</template>
                  </span>
                </div>
                <span
                  v-else
                  class="text-sm text-muted"
                >{{ t('huvela.goals.plans.line_not_measured') }}</span>
              </template>
              <span
                v-if="line.reporter"
                class="text-sm text-muted"
              >{{ t('huvela.goals.plans.reporter', { name: line.reporter.name ?? t('huvela.goals.plans.owner.hidden') }) }}</span>
            </li>
          </ul>
        </section>

        <GoalUpdates
          :goal="data"
          @changed="goal.refresh()"
        />
        <GoalFollowUp
          v-if="data.view === 'full'"
          :goal-id="data.id"
          :comments="data.comments"
          :initiatives="data.initiatives"
          :may-comment="data.mayComment"
          :may-edit="data.can.edit"
          @changed="goal.refresh()"
        />
        <GoalClosing
          v-if="data.view === 'full' && (data.state === 'active' || data.state === 'closed')"
          :key="`${data.id}:${data.version}`"
          :goal-id="data.id"
          @changed="goal.refresh()"
        />

        <section class="flex flex-col gap-3">
          <ImansSectionHeader
            :title="t('huvela.goals.plans.facts')"
            :level="3"
          />
          <dl class="grid grid-cols-1 gap-3 @3xl:grid-cols-2">
            <div
              v-if="data.accountable"
              class="flex flex-col gap-1"
            >
              <dt class="text-sm text-muted">
                {{ t('huvela.goals.plans.fields.accountable') }}
              </dt>
              <dd>{{ data.accountable.name ?? t('huvela.goals.plans.owner.hidden') }}</dd>
            </div>
            <div class="flex flex-col gap-1">
              <dt class="text-sm text-muted">
                {{ t('huvela.goals.plans.fields.period') }}
              </dt>
              <dd>{{ t('huvela.goals.cycles.period', { from: format.date(data.startsOn), to: format.date(data.dueOn) }) }}</dd>
            </div>
            <div
              v-if="data.setBy"
              class="flex flex-col gap-1"
            >
              <dt class="text-sm text-muted">
                {{ t('huvela.goals.plans.fields.set_by') }}
              </dt>
              <dd>{{ t(`huvela.goals.plans.set_by.${data.setBy}`) }}</dd>
            </div>
            <div
              v-if="data.activatedOn"
              class="flex flex-col gap-1"
            >
              <dt class="text-sm text-muted">
                {{ t('huvela.goals.plans.fields.activated_on') }}
              </dt>
              <dd>
                {{ format.date(data.activatedOn) }}
                <UBadge
                  v-if="data.addedAfterLock"
                  :label="t('huvela.goals.plans.added_after_lock')"
                  color="neutral"
                  variant="subtle"
                />
              </dd>
            </div>
            <div
              v-if="data.view === 'full'"
              class="flex flex-col gap-1"
            >
              <dt class="text-sm text-muted">
                {{ t('huvela.goals.plans.audience.contributors') }}
              </dt>
              <dd>
                {{ data.contributors.length === 0 ? t('huvela.goals.plans.audience.none') : data.contributors.map((item) => item.label ?? t('huvela.goals.plans.owner.hidden')).join(', ') }}
              </dd>
            </div>
          </dl>
        </section>

        <GoalForm
          v-if="data.can.edit"
          v-model:open="editOpen"
          :goal="data"
          @saved="goal.refresh()"
        />
        <AudienceForm
          v-if="data.can.manageAudience"
          v-model:open="audienceOpen"
          :goal="data"
          @saved="goal.refresh()"
        />
        <CancelGoalForm
          v-if="data.can.cancel"
          v-model:open="cancelOpen"
          :goal="data"
          @saved="goal.refresh()"
        />
      </div>
    </template>
  </HuvelaRegion>
</template>

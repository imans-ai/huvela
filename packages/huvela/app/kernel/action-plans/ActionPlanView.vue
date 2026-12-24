<script setup lang="ts">
/**
 * An Action Plan (ADR 0172), for an Origin Kind's page to embed: what the plan is, its owner, dates
 * and state, its progress, its actions (`ActionPlanActions`) and its Plan Updates, newest first.
 * Whoever manages it activates it, adds actions, records Plan Updates and closes it; an action
 * owner sees the summary and their own actions only. The page around it shows the finding (the
 * Origin Kind's own fields). Phone first: one column; the facts become two columns from `@md`.
 */
import { computed, ref } from 'vue';
import { HuvelaRegion } from '../screens';
import { useTimeFormat } from '../time';
import ActionForm from './ActionForm.vue';
import ActionPlanActions from './ActionPlanActions.vue';
import ClosePlanForm from './ClosePlanForm.vue';
import PlanUpdateForm from './PlanUpdateForm.vue';
import { usePlan, usePlanCommands } from './queries';
import { type PlanView, planStateColor, progressPercent, updateStatusColor, updateStatusIcon } from './types';

const props = defineProps<{ planId: string }>();
const emit = defineEmits<{ changed: [] }>();

const { t } = useI18n();
const format = useTimeFormat();
const toast = useToast();
const confirm = useImansConfirm();

const plan = usePlan(() => props.planId);
const commands = usePlanCommands(() => props.planId);
const actionOpen = ref(false);
const updateOpen = ref(false);
const closeOpen = ref(false);

const notFound = computed(() => ({ title: t('huvela.action_plans.view.not_found_title'), description: t('huvela.action_plans.view.not_found_description') }));

function scopeText(view: PlanView): string {
  return t(`huvela.action_plans.scopes.${view.scope.kind}`);
}

function datesText(view: PlanView): string {
  if (view.startsOn && view.dueOn) return t('huvela.action_plans.view.dates_range', { from: format.date(view.startsOn), to: format.date(view.dueOn) });
  if (view.dueOn) return t('huvela.action_plans.view.dates_due', { date: format.date(view.dueOn) });
  return t('huvela.action_plans.view.no_dates');
}

async function changed() {
  await plan.refresh();
  emit('changed');
}

async function activate(view: PlanView) {
  const confirmed = await confirm({
    title: t('huvela.action_plans.activate.title', { title: view.title }),
    description: t('huvela.action_plans.activate.description'),
    confirmLabel: t('huvela.action_plans.activate.confirm'),
  });
  if (!confirmed) return;
  const done = await commands.activate.run({}, { expectedVersion: view.version });
  if (!done) {
    toast.add({ title: commands.activate.message, color: 'error', icon: 'i-lucide-circle-alert' });
    return;
  }
  toast.add({ title: t('huvela.action_plans.activate.done'), color: 'success', icon: 'i-lucide-check' });
  await changed();
}
</script>

<template>
  <HuvelaRegion
    :query="plan"
    :not-found="notFound"
  >
    <template #default="{ data }">
      <div class="flex flex-col gap-6">
        <UCard>
          <div class="flex flex-col gap-4">
            <div class="flex flex-wrap items-start justify-between gap-3">
              <div class="flex min-w-0 flex-col gap-1">
                <span class="text-sm text-muted">{{ data.originLabelKey ? t(data.originLabelKey) : '' }}</span>
                <h2 class="font-heading text-lg font-medium text-highlighted">
                  {{ data.title }}
                </h2>
              </div>
              <div class="flex flex-wrap gap-2">
                <UBadge
                  :label="t(`huvela.action_plans.states.${data.state}`)"
                  :color="planStateColor(data.state)"
                  variant="subtle"
                />
                <UBadge
                  v-if="data.overdue"
                  :label="t('huvela.action_plans.badges.overdue')"
                  color="error"
                  variant="subtle"
                  icon="i-lucide-clock-alert"
                />
                <UBadge
                  v-if="data.latestStatus"
                  :label="t(`huvela.action_plans.statuses.${data.latestStatus}`)"
                  :color="updateStatusColor(data.latestStatus)"
                  :icon="updateStatusIcon(data.latestStatus)"
                  variant="subtle"
                />
              </div>
            </div>
            <dl class="grid grid-cols-1 gap-3 text-sm @md:grid-cols-2">
              <div class="flex flex-col gap-1">
                <dt class="text-muted">
                  {{ t('huvela.action_plans.fields.owner') }}
                </dt>
                <dd>{{ data.owner.name ?? t('huvela.action_plans.unknown_person') }}</dd>
              </div>
              <div class="flex flex-col gap-1">
                <dt class="text-muted">
                  {{ t('huvela.action_plans.fields.scope') }}
                </dt>
                <dd>{{ scopeText(data) }}</dd>
              </div>
              <div class="flex flex-col gap-1">
                <dt class="text-muted">
                  {{ t('huvela.action_plans.fields.dates') }}
                </dt>
                <dd>{{ datesText(data) }}</dd>
              </div>
              <div
                v-if="data.progress"
                class="flex flex-col gap-1"
              >
                <dt class="text-muted">
                  {{ t('huvela.action_plans.fields.progress') }}
                </dt>
                <dd>
                  {{ t('huvela.action_plans.view.progress', { done: data.progress.done, total: data.progress.open + data.progress.done }) }}
                  <template v-if="data.progress.overdue > 0">
                    · {{ t('huvela.action_plans.view.overdue_count', { count: data.progress.overdue }, data.progress.overdue) }}
                  </template>
                </dd>
                <dd v-if="progressPercent(data.progress) !== null">
                  <UProgress
                    :model-value="progressPercent(data.progress)"
                    :aria-label="t('huvela.action_plans.fields.progress')"
                  />
                </dd>
              </div>
            </dl>
            <UAlert
              v-if="data.state === 'not_pursued' || (data.state === 'cancelled' && data.closeReason)"
              :title="t(`huvela.action_plans.view.closed.${data.state}`)"
              :description="data.closeReason ?? undefined"
              color="neutral"
              variant="subtle"
              icon="i-lucide-info"
            />
            <UAlert
              v-if="data.access === 'summary'"
              :title="t('huvela.action_plans.view.summary_title')"
              :description="t('huvela.action_plans.view.summary_description')"
              color="neutral"
              variant="subtle"
              icon="i-lucide-eye-off"
            />
            <div
              v-if="data.can.activate || data.can.recordUpdate || data.can.close"
              class="flex flex-wrap gap-2"
            >
              <UButton
                v-if="data.can.activate"
                :label="t('huvela.action_plans.activate.action')"
                icon="i-lucide-play"
                color="primary"
                :loading="commands.activate.pending"
                @click="activate(data)"
              />
              <UButton
                v-if="data.can.recordUpdate"
                :label="t('huvela.action_plans.update.action')"
                icon="i-lucide-message-square-plus"
                color="primary"
                @click="updateOpen = true"
              />
              <UButton
                v-if="data.can.close"
                :label="t('huvela.action_plans.close.action')"
                icon="i-lucide-flag"
                color="neutral"
                variant="outline"
                @click="closeOpen = true"
              />
            </div>
          </div>
        </UCard>

        <section class="flex flex-col gap-3">
          <ImansSectionHeader
            :title="t('huvela.action_plans.actions.title')"
            :description="data.access === 'summary' ? t('huvela.action_plans.actions.mine_only') : undefined"
          >
            <template
              v-if="data.can.addAction"
              #actions
            >
              <UButton
                :label="t('huvela.action_plans.actions.add')"
                icon="i-lucide-plus"
                @click="actionOpen = true"
              />
            </template>
          </ImansSectionHeader>
          <ActionPlanActions
            :plan="data"
            @changed="changed()"
          />
        </section>

        <section
          v-if="data.access !== 'summary'"
          class="flex flex-col gap-3"
        >
          <ImansSectionHeader :title="t('huvela.action_plans.updates.title')" />
          <p
            v-if="data.updates.length === 0"
            class="text-sm text-muted"
          >
            {{ t('huvela.action_plans.updates.empty') }}
          </p>
          <ol
            v-else
            class="flex flex-col gap-3"
          >
            <li
              v-for="update in data.updates"
              :key="update.id"
              class="flex flex-col gap-1 rounded-md border border-default p-3"
            >
              <div class="flex flex-wrap items-center gap-2">
                <UBadge
                  :label="t(`huvela.action_plans.statuses.${update.status}`)"
                  :color="updateStatusColor(update.status)"
                  :icon="updateStatusIcon(update.status)"
                  variant="subtle"
                />
                <span class="text-sm text-muted">
                  {{ t('huvela.action_plans.updates.by', { name: update.recordedBy?.name ?? t('huvela.action_plans.unknown_person'), date: format.instant(update.recordedAt) }) }}
                </span>
              </div>
              <p class="whitespace-pre-line text-sm">
                {{ update.note }}
              </p>
            </li>
          </ol>
        </section>
      </div>
      <ActionForm
        v-model:open="actionOpen"
        :plan="data"
        @saved="changed()"
      />
      <PlanUpdateForm
        v-model:open="updateOpen"
        :plan="data"
        @saved="changed()"
      />
      <ClosePlanForm
        v-model:open="closeOpen"
        :plan="data"
        @saved="changed()"
      />
    </template>
  </HuvelaRegion>
</template>

<script setup lang="ts">
/**
 * One Goal Cycle (`/huvela/goals/cycles/[id]`): its phase line against its dates, with the phase it
 * is in today in its own time zone, its scope and parent, the settings, and a link to its goals. A
 * Goals Steward changes it in the cycle form. It also holds the programme statistics
 * (`programme`) and the closing (`closing`).
 */
import { computed, ref } from 'vue';
import { HuvelaRegion } from '../../../kernel/screens';
import { useTimeFormat } from '../../../kernel/time';
import { CycleClosing } from '../closing';
import ProgrammeStats from '../programme/ProgrammeStats.vue';
import CycleForm from './CycleForm.vue';
import { CYCLE_PHASES, type CycleView, cycleMilestones } from './model';
import { useGoalCycle } from './queries';

const props = defineProps<{ id: string }>();

const { t } = useI18n();
const format = useTimeFormat();
const session = useImansSession();
const canManage = computed(() => session.can('huvela.goals.manage'));
const cycle = useGoalCycle(() => props.id);
const formOpen = ref(false);

const scopeLabel = (item: CycleView) => (item.scope.kind === 'organization' ? t('huvela.goals.cycles.scopes.organization') : item.scope.label ?? t(`huvela.goals.cycles.scopes.${item.scope.kind}`));
const phaseIndex = (item: CycleView) => CYCLE_PHASES.indexOf(item.phase);
</script>

<template>
  <HuvelaRegion :query="cycle">
    <template #default="{ data }">
      <div class="flex flex-col gap-8">
        <div class="flex flex-col gap-3 @3xl:flex-row @3xl:items-start @3xl:justify-between">
          <div class="flex flex-col gap-1">
            <ImansSectionHeader
              :title="data.name"
              :level="2"
            />
            <span class="flex flex-wrap items-center gap-2 text-sm text-muted">
              <UBadge
                :label="t(`huvela.goals.cycles.phases.${data.phase}`)"
                color="neutral"
                variant="subtle"
              />
              <span>{{ t('huvela.goals.cycles.period', { from: format.date(data.startsOn), to: format.date(data.endsOn) }) }}</span>
              <span>· {{ scopeLabel(data) }}</span>
            </span>
          </div>
          <div class="flex flex-wrap gap-2">
            <UButton
              :label="t('huvela.goals.cycles.goals_link')"
              icon="i-lucide-target"
              color="neutral"
              variant="outline"
              :to="`/huvela/goals?cycle=${data.id}`"
            />
            <UButton
              v-if="canManage && data.state === 'open'"
              :label="t('huvela.goals.cycles.edit')"
              icon="i-lucide-pencil"
              color="primary"
              @click="formOpen = true"
            />
          </div>
        </div>

        <section class="flex flex-col gap-3">
          <ImansSectionHeader
            :title="t('huvela.goals.cycles.phase_line')"
            :description="t('huvela.goals.cycles.phase_line_help', { zone: data.timeZone })"
            :level="3"
          />
          <ol class="flex flex-col gap-2 @3xl:flex-row @3xl:gap-0">
            <li
              v-for="(milestone, index) in cycleMilestones(data)"
              :key="milestone.key"
              class="flex flex-1 items-center gap-3 rounded-md border border-default p-3 @3xl:flex-col @3xl:items-start @3xl:rounded-none @3xl:border-y @3xl:border-l @3xl:last:border-r @3xl:first:rounded-l-md @3xl:last:rounded-r-md"
              :class="index === phaseIndex(data) ? 'bg-elevated' : ''"
            >
              <span class="text-sm font-medium text-highlighted">{{ t(`huvela.goals.cycles.milestones.${milestone.key}`) }}</span>
              <span class="text-sm text-muted">{{ format.date(milestone.on) }}</span>
              <UBadge
                v-if="index === phaseIndex(data)"
                :label="t(`huvela.goals.cycles.phases.${data.phase}`)"
                icon="i-lucide-map-pin"
                color="primary"
                variant="subtle"
              />
            </li>
          </ol>
        </section>

        <section class="flex flex-col gap-3">
          <ImansSectionHeader
            :title="t('huvela.goals.cycles.form.settings')"
            :level="3"
          />
          <dl class="grid grid-cols-1 gap-3 @3xl:grid-cols-2">
            <div class="flex flex-col gap-1">
              <dt class="text-sm text-muted">
                {{ t('huvela.goals.cycles.fields.parent') }}
              </dt>
              <dd>{{ data.parentName ?? '—' }}</dd>
            </div>
            <div class="flex flex-col gap-1">
              <dt class="text-sm text-muted">
                {{ t('huvela.goals.cycles.fields.approval') }}
              </dt>
              <dd>{{ t(`huvela.goals.cycles.approval.${data.settings.approval}`) }}</dd>
            </div>
            <div class="flex flex-col gap-1">
              <dt class="text-sm text-muted">
                {{ t('huvela.goals.cycles.fields.update_cadence') }}
              </dt>
              <dd>{{ t(`huvela.goals.cycles.cadence.${data.settings.updateCadence}`) }}</dd>
            </div>
            <div class="flex flex-col gap-1">
              <dt class="text-sm text-muted">
                {{ t('huvela.goals.cycles.fields.grace_days') }}
              </dt>
              <dd>{{ t('huvela.goals.cycles.days', { count: data.settings.graceDays }, data.settings.graceDays) }}</dd>
            </div>
            <div class="flex flex-col gap-1">
              <dt class="text-sm text-muted">
                {{ t('huvela.goals.cycles.fields.person_goal_visibility') }}
              </dt>
              <dd>{{ t(`huvela.goals.plans.visibility.${data.settings.personGoalVisibility}`) }}</dd>
            </div>
            <div class="flex flex-col gap-1">
              <dt class="text-sm text-muted">
                {{ t('huvela.goals.cycles.fields.goal_weights') }}
              </dt>
              <dd>{{ data.settings.goalWeights ? t('huvela.goals.cycles.yes') : t('huvela.goals.cycles.no') }}</dd>
            </div>
            <div class="flex flex-col gap-1">
              <dt class="text-sm text-muted">
                {{ t('huvela.goals.cycles.fields.code') }}
              </dt>
              <dd class="text-muted">
                {{ data.code }}
              </dd>
            </div>
          </dl>
        </section>
        <ProgrammeStats
          v-if="canManage"
          :cycle-id="data.id"
        />
        <CycleClosing
          v-if="canManage && data.state === 'open'"
          :id="data.id"
          :version="data.version"
          @changed="cycle.refresh()"
        />
        <CycleForm
          v-model:open="formOpen"
          :cycle="data"
          @saved="cycle.refresh()"
        />
      </div>
    </template>
  </HuvelaRegion>
</template>

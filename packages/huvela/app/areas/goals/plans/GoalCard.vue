<script setup lang="ts">
/**
 * One goal as a card (the UX note): the title, who owns it, the declared status, the progress bar
 * with its coverage when the goal is measured, the due date, the state when it is not active, and
 * whether it is Stale. A goal that is not measured says so in words; it is never shown as 0 %. No
 * score, no rank. The card is a link to the shared detail under `linkBase`.
 */
import { computed } from 'vue';
import { useTimeFormat } from '../../../kernel/time';
import { type GoalCard, progressPercent } from './model';

const props = withDefaults(defineProps<{
  goal: GoalCard;
  /** Where the detail lives: `/huvela/me/goals` or `/huvela/goals`. */
  linkBase?: string;
  /** Shows the owner's name or unit (lists that mix owners). */
  showOwner?: boolean;
}>(), {
  linkBase: '/huvela/goals',
  showOwner: true,
});

const { t } = useI18n();
const format = useTimeFormat();
const percent = computed(() => progressPercent(props.goal));
const owner = computed(() => (props.goal.owner.kind === 'organization' ? t('huvela.goals.plans.owner.organization') : props.goal.owner.label ?? t('huvela.goals.plans.owner.hidden')));
const measured = computed(() => percent.value !== null);
const coverage = computed(() => Math.round((props.goal.progress?.coverage ?? 0) * 100));
</script>

<template>
  <NuxtLink
    :to="`${linkBase}/${goal.id}`"
    class="flex min-h-16 flex-col gap-3 rounded-md border border-default p-4 hover:bg-elevated"
  >
    <div class="flex flex-col gap-1 @3xl:flex-row @3xl:items-start @3xl:justify-between @3xl:gap-4">
      <div class="flex flex-col gap-1">
        <span class="font-medium text-highlighted">{{ goal.title }}</span>
        <span
          v-if="showOwner"
          class="text-sm text-muted"
        >{{ owner }} · {{ goal.cycle.name }}</span>
      </div>
      <div class="flex flex-wrap items-center gap-2">
        <UBadge
          v-if="goal.state !== 'active'"
          :label="t(`huvela.goals.plans.states.${goal.state}`)"
          color="neutral"
          variant="outline"
        />
        <UBadge
          v-if="goal.status"
          :label="t(`huvela.goals.plans.statuses.${goal.status}`)"
          :icon="goal.status === 'on_track' ? 'i-lucide-circle-check' : goal.status === 'not_reported' ? 'i-lucide-circle-dashed' : 'i-lucide-circle-alert'"
          color="neutral"
          variant="subtle"
        />
        <UBadge
          v-if="goal.stale"
          :label="t('huvela.goals.updates.stale_badge')"
          icon="i-lucide-clock-alert"
          color="neutral"
          variant="subtle"
        />
        <UBadge
          v-if="goal.visibility === 'restricted'"
          :label="t('huvela.goals.plans.visibility.restricted')"
          icon="i-lucide-lock"
          color="neutral"
          variant="subtle"
        />
      </div>
    </div>
    <div
      v-if="measured"
      class="flex flex-col gap-1"
    >
      <UProgress
        :model-value="percent"
        :aria-label="t('huvela.goals.plans.progress')"
      />
      <span class="text-sm text-muted">
        {{ t('huvela.goals.plans.progress_line', { percent, coverage }) }}
      </span>
    </div>
    <span
      v-else-if="goal.progress !== null"
      class="text-sm text-muted"
    >
      {{ goal.hasKeyResults ? t('huvela.goals.plans.not_measured_yet') : t('huvela.goals.plans.not_measured') }}
    </span>
    <span class="text-sm text-muted">
      {{ t('huvela.goals.plans.due_on', { date: format.date(goal.dueOn) }) }}
    </span>
  </NuxtLink>
</template>

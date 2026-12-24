<script setup lang="ts">
/**
 * A Checklist (ADR 0007): its template, the Person it is about, how much is done and each Task with
 * its owners, due day and state (overdue and waiting computed by the server). Each row opens the
 * Task page. An area's page embeds it; the Checklist page shows it alone.
 */
import { computed } from 'vue';
import { profileKeyLabel } from '../access';
import { useTimeFormat } from '../time';
import { type ChecklistView, ownersText, progressPercent, taskBadge, taskTitle, templateName } from './forms';

const props = defineProps<{
  checklist: ChecklistView;
  /** The Task the page shows, marked in the list. */
  currentTaskId?: string | null;
}>();

const { t, te } = useI18n();
const format = useTimeFormat();

const names = {
  profile: (key: string) => profileKeyLabel(key, t),
  role: (role: string) => (te(`huvela.tasks.roles.${role}`) ? t(`huvela.tasks.roles.${role}`) : t('huvela.tasks.owner_rules.participant')),
};

const STATE_COLORS = { open: 'info', done: 'success', cancelled: 'neutral' } as const;
const percent = computed(() => progressPercent(props.checklist.progress));
const titles = computed(() => new Map(props.checklist.tasks.map(item => [item.key, taskTitle(item, t)])));
const waitingText = (keys: readonly string[]) => t('huvela.tasks.checklist.waiting_on', { tasks: keys.map(key => titles.value.get(key) ?? key).join(', ') });
</script>

<template>
  <UCard>
    <div class="flex flex-col gap-4">
      <div class="flex flex-wrap items-start justify-between gap-3">
        <div class="flex flex-col gap-1">
          <h2 class="font-heading text-lg font-medium text-highlighted">
            {{ templateName(checklist, t) }}
          </h2>
          <p
            v-if="checklist.personName"
            class="text-sm text-muted"
          >
            {{ t('huvela.tasks.checklist.about', { person: checklist.personName }) }}
          </p>
          <p class="text-sm text-muted">
            {{ t('huvela.tasks.checklist.anchor', { date: format.date(checklist.anchor) }) }}
          </p>
        </div>
        <UBadge
          :label="t(`huvela.tasks.list_states.${checklist.state}`)"
          :color="STATE_COLORS[checklist.state]"
          variant="subtle"
        />
      </div>
      <div class="flex flex-col gap-2">
        <UProgress
          :model-value="percent"
          :aria-label="t('huvela.tasks.checklist.progress_label')"
        />
        <p class="text-sm text-muted">
          {{ t('huvela.tasks.checklist.progress', { done: checklist.progress.done, total: checklist.progress.total }) }}
          <span v-if="checklist.progress.overdue > 0">· {{ t('huvela.tasks.checklist.overdue', { count: checklist.progress.overdue }) }}</span>
        </p>
        <p
          v-if="checklist.state === 'cancelled' && checklist.cancelReason"
          class="text-sm text-muted"
        >
          {{ t('huvela.tasks.checklist.cancelled', { reason: checklist.cancelReason }) }}
        </p>
      </div>
      <ul
        class="flex flex-col divide-y divide-default"
        :aria-label="t('huvela.tasks.checklist.tasks_label')"
      >
        <li
          v-for="item in checklist.tasks"
          :key="item.id"
        >
          <ULink
            :to="item.link"
            :aria-current="item.id === currentTaskId ? 'page' : undefined"
            class="flex min-h-16 flex-col gap-1 py-3 @md:flex-row @md:items-center @md:justify-between @md:gap-4"
          >
            <div class="flex items-start gap-3">
              <UIcon
                :name="item.state === 'done' ? 'i-lucide-circle-check' : 'i-lucide-circle'"
                :class="item.state === 'done' ? 'mt-0.5 size-5 shrink-0 text-success' : 'mt-0.5 size-5 shrink-0 text-muted'"
              />
              <div class="flex flex-col gap-1">
                <span :class="item.id === currentTaskId ? 'font-medium text-highlighted' : 'text-highlighted'">{{ taskTitle(item, t) }}</span>
                <span class="text-sm text-muted">{{ ownersText(item, t, names) }}</span>
                <span
                  v-if="item.waitingOn.length > 0"
                  class="text-sm text-muted"
                >{{ waitingText(item.waitingOn) }}</span>
              </div>
            </div>
            <div class="flex flex-wrap items-center gap-2 pl-8 @md:pl-0">
              <span
                v-if="item.dueOn && item.state === 'open'"
                class="text-sm text-muted"
              >{{ t('huvela.tasks.checklist.due', { date: format.date(item.dueOn) }) }}</span>
              <span
                v-if="item.completedAt"
                class="text-sm text-muted"
              >{{ t('huvela.tasks.checklist.done_on', { date: format.instant(item.completedAt) }) }}</span>
              <UBadge
                :label="t(`huvela.tasks.badges.${taskBadge(item).key}`)"
                :color="taskBadge(item).color"
                variant="subtle"
              />
            </div>
          </ULink>
        </li>
      </ul>
    </div>
  </UCard>
</template>

<script setup lang="ts">
/**
 * The Development Plans section of My team › Growth (`/huvela/team/growth`): one row per direct
 * report today, with their active plan and its progress in words, a draft of the viewer's waiting
 * for acceptance, or "No plan yet". A row opens the report's plans in a slideover, where the
 * manager drafts a plan, edits it and records progress. Rows of at least 64px, one column, no
 * table.
 */
import { ref } from 'vue';
import { HuvelaRegion } from '../../../kernel/screens';
import PersonPlanPanel from './PersonPlanPanel.vue';
import { useTeamPlans } from './queries';
import type { TeamPlanRow } from './types';

const { t } = useI18n();
const team = useTeamPlans();
const openFor = ref<TeamPlanRow | null>(null);
const panelOpen = ref(false);

const ROW = 'flex min-h-16 w-full items-center gap-4 rounded-md border border-default bg-default p-4 text-start hover:border-accented hover:bg-elevated/50 focus-visible:ring-2 focus-visible:ring-primary focus-visible:outline-none motion-safe:transition-colors';

function detail(row: TeamPlanRow): string {
  if (!row.plan) return t('huvela.performance.development.team.no_plan');
  if (row.plan.state === 'draft') return t('huvela.performance.development.team.awaiting', { name: row.person.displayName ?? '—' });
  const progress = t('huvela.performance.development.plan.progress', { done: row.plan.progress.done, total: row.plan.progress.total }, row.plan.progress.total);
  return row.plan.progress.overdue > 0
    ? `${progress} · ${t('huvela.performance.development.plan.overdue', { count: row.plan.progress.overdue }, row.plan.progress.overdue)}`
    : progress;
}

function open(row: TeamPlanRow): void {
  openFor.value = row;
  panelOpen.value = true;
}
</script>

<template>
  <section
    class="flex flex-col gap-3"
    aria-labelledby="team-growth-development"
  >
    <h2
      id="team-growth-development"
      class="font-heading text-lg font-semibold text-highlighted"
    >
      {{ t('huvela.performance.development.team.heading') }}
    </h2>
    <HuvelaRegion
      :query="team"
      :empty="{ icon: 'i-lucide-trending-up', title: t('huvela.performance.development.team.empty_title'), description: t('huvela.performance.development.team.empty_description') }"
    >
      <template #default="{ data }">
        <p
          v-if="data.length === 0"
          class="text-sm text-muted"
        >
          {{ t('huvela.performance.development.team.empty_description') }}
        </p>
        <ul
          v-else
          role="list"
          class="grid grid-cols-1 gap-3"
        >
          <li
            v-for="row in data"
            :key="row.person.personId"
          >
            <button
              type="button"
              :class="ROW"
              @click="open(row)"
            >
              <UIcon
                :name="row.plan ? 'i-lucide-trending-up' : 'i-lucide-circle-dashed'"
                class="size-6 shrink-0 text-dimmed"
                aria-hidden="true"
              />
              <span class="min-w-0 flex-1">
                <span class="block font-heading text-base font-medium text-highlighted">
                  {{ row.person.displayName ?? '—' }}
                </span>
                <span class="mt-1 block text-sm text-muted">
                  {{ row.plan ? `${row.plan.title} · ${detail(row)}` : detail(row) }}
                </span>
              </span>
              <UBadge
                v-if="row.plan?.notSeenByPerson"
                color="neutral"
                variant="subtle"
                icon="i-lucide-eye-off"
                :label="t('huvela.performance.development.team.not_seen')"
              />
              <UIcon
                name="i-lucide-chevron-right"
                class="size-5 shrink-0 text-dimmed"
                aria-hidden="true"
              />
            </button>
          </li>
        </ul>
      </template>
    </HuvelaRegion>
    <USlideover
      v-model:open="panelOpen"
      :title="t('huvela.performance.development.team.panel_title', { name: openFor?.person.displayName ?? '—' })"
    >
      <template #body>
        <PersonPlanPanel
          v-if="openFor"
          :person-id="openFor.person.personId"
          @changed="team.refresh()"
        />
      </template>
    </USlideover>
  </section>
</template>

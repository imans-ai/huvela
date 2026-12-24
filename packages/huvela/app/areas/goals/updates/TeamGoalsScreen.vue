<script setup lang="ts">
/**
 * Team goals (`/huvela/team/goals`): one row per current report, ordered by what needs action (the
 * manager changed, a stale goal, a goal at risk or off track, no plan, nothing declared yet) and
 * never by progress, with their goals as cards; the collective goals the viewer is Accountable for;
 * and the worklist (hand-over notes, goals to review after a change). A cycle switcher when more
 * than one is open.
 *
 * What this screen never does: no ranking, no headline score, no total of anyone's
 * attainment, and an unmeasured goal is never shown as a number. On a phone: one column of large
 * rows, no table.
 */
import { computed, ref } from 'vue';
import { HuvelaNothingForYou, HuvelaRegion } from '../../../kernel/screens';
import { useTimeFormat } from '../../../kernel/time';
import GoalCard from '../plans/GoalCard.vue';
import AttentionList from './AttentionList.vue';
import type { TeamFlag } from './model';
import { useTeamGoals } from './queries';

const { t } = useI18n();
const format = useTimeFormat();
const KEY = 'huvela.goals.updates.team';
const cycleId = ref<string | null>(null);
const team = useTeamGoals(cycleId);

const ALL = 'all';
const cycleItems = computed(() => [
  { value: ALL, label: t('huvela.goals.plans.mine.all_cycles') },
  ...(team.data?.cycles ?? []).map(cycle => ({ value: cycle.id, label: cycle.name })),
]);
const cycleChoice = computed({
  get: () => cycleId.value ?? ALL,
  set: (value: string) => {
    cycleId.value = value === ALL ? null : value;
  },
});
const nothing = computed(() => team.data !== undefined && team.data.rows.length === 0 && team.data.accountable.length === 0);

const FLAG_ICONS: Record<TeamFlag, string> = {
  manager_changed: 'i-lucide-user-round-cog',
  stale: 'i-lucide-clock-alert',
  at_risk: 'i-lucide-circle-alert',
  no_plan: 'i-lucide-circle-dashed',
  not_reported: 'i-lucide-message-square-dashed',
};
</script>

<template>
  <div class="flex flex-col gap-8">
    <AttentionList :cycle-id="cycleId" />
    <HuvelaRegion :query="team">
      <template #default="{ data }">
        <HuvelaNothingForYou
          v-if="nothing"
          icon="i-lucide-users"
          :title="t(`${KEY}.nothing.title`)"
          :description="t(`${KEY}.nothing.description`)"
        />
        <div
          v-else
          class="flex flex-col gap-8"
        >
          <UFormField
            v-if="data.cycles.length > 1"
            name="cycle"
            :label="t('huvela.goals.plans.fields.cycle')"
          >
            <USelect
              v-model="cycleChoice"
              class="w-full @3xl:w-72"
              :items="cycleItems"
            />
          </UFormField>

          <section
            v-if="data.rows.length > 0"
            class="flex flex-col gap-3"
          >
            <ImansSectionHeader
              :title="t(`${KEY}.reports`)"
              :description="t(`${KEY}.reports_help`)"
              :level="2"
            />
            <ul class="flex flex-col gap-4">
              <li
                v-for="row in data.rows"
                :key="row.relationshipId"
                class="flex flex-col gap-3 rounded-md border border-default p-4"
              >
                <div class="flex flex-col gap-2 @3xl:flex-row @3xl:items-start @3xl:justify-between">
                  <div class="flex flex-col gap-1">
                    <span class="font-medium text-highlighted">{{ row.name ?? t('huvela.goals.plans.owner.hidden') }}</span>
                    <span class="text-sm text-muted">
                      {{ row.lastUpdateOn ? t(`${KEY}.last_update`, { date: format.date(row.lastUpdateOn) }) : t(`${KEY}.no_update`) }}
                      · {{ t(`${KEY}.counts`, { active: row.counts.active, drafts: row.counts.drafts }) }}
                    </span>
                  </div>
                  <div
                    v-if="row.flags.length > 0"
                    class="flex flex-wrap gap-2"
                  >
                    <UBadge
                      v-for="flag in row.flags"
                      :key="flag"
                      :label="t(`${KEY}.flags.${flag}`)"
                      :icon="FLAG_ICONS[flag]"
                      color="neutral"
                      variant="subtle"
                    />
                  </div>
                </div>
                <p
                  v-if="row.goals.length === 0"
                  class="text-sm text-muted"
                >
                  {{ t(`${KEY}.no_goals`) }}
                </p>
                <ul
                  v-else
                  class="flex flex-col gap-2"
                >
                  <li
                    v-for="card in row.goals"
                    :key="card.id"
                  >
                    <GoalCard
                      :goal="card"
                      :show-owner="false"
                    />
                  </li>
                </ul>
              </li>
            </ul>
          </section>

          <section
            v-if="data.accountable.length > 0"
            class="flex flex-col gap-3"
          >
            <ImansSectionHeader
              :title="t(`${KEY}.accountable`)"
              :description="t(`${KEY}.accountable_help`)"
              :level="2"
            />
            <ul class="flex flex-col gap-2">
              <li
                v-for="card in data.accountable"
                :key="card.id"
              >
                <GoalCard :goal="card" />
              </li>
            </ul>
          </section>
        </div>
      </template>
    </HuvelaRegion>
  </div>
</template>

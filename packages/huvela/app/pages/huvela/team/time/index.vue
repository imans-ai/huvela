<script setup lang="ts">
/**
 * The team board (`/huvela/team/time`): the manager's current reports today, with inferred presence
 * (in, on break, out, not expected, unknown) and the time of the last mark, today's expectation,
 * lateness and how many days need attention. A missing punch never establishes absence: a person
 * without marks is "unknown". Teammates never see it. A viewer who manages nobody sees why the page
 * is empty. One column of rows at every width; each row opens the report's days.
 */
import { computed } from 'vue';
import { type BoardRow, type Presence, useTeamBoard, wallTimeOf } from '../../../../areas/worktime';
import { HuvelaNothingForYou, HuvelaRegion } from '../../../../kernel/screens';

definePageMeta({
  layout: 'shell',
  breadcrumb: [{ labelKey: 'huvela.nav.sections.team', to: '/huvela/team' }, { labelKey: 'huvela.worktime.nav.team_time' }],
  permission: 'huvela.team.use',
});

const { t, locale } = useI18n();
const KEY = 'huvela.worktime.results';
const board = useTeamBoard();
const time = (row: BoardRow, instant: string | null) => (instant ? wallTimeOf(instant, row.zone ?? 'UTC', locale.value) : '—');

const PRESENCE: Readonly<Record<Presence, { color: 'success' | 'info' | 'neutral' | 'warning'; icon: string }>> = {
  in: { color: 'success', icon: 'i-lucide-log-in' },
  on_break: { color: 'info', icon: 'i-lucide-coffee' },
  out: { color: 'neutral', icon: 'i-lucide-log-out' },
  not_expected: { color: 'neutral', icon: 'i-lucide-moon' },
  unknown: { color: 'warning', icon: 'i-lucide-circle-help' },
};
const counts = computed(() => {
  const rows = board.data?.rows ?? [];
  return { in: rows.filter(row => row.presence === 'in').length, attention: rows.reduce((sum, row) => sum + row.attention, 0) };
});
const expectation = (row: BoardRow) => (row.expectedFrom && row.expectedTo
  ? t(`${KEY}.board.expected`, { from: time(row, row.expectedFrom), to: time(row, row.expectedTo) })
  : row.expectedState === 'unknown' || row.expectedKind === null
    ? t(`${KEY}.board.expected_unknown`)
    : t(`huvela.worktime.arrangements.expected_kinds.${row.expectedKind}`));
</script>

<template>
  <ImansPage
    id="huvela-team-time"
    width="medium"
    :title="t(`${KEY}.board.title`)"
    :description="t(`${KEY}.board.description`)"
  >
    <HuvelaRegion :query="board">
      <template #default="{ data }">
        <HuvelaNothingForYou
          v-if="!data.managesAnyone"
          icon="i-lucide-users"
          :title="t(`${KEY}.board.nobody_title`)"
          :description="t(`${KEY}.board.nobody_description`)"
        />
        <div
          v-else
          class="flex flex-col gap-4"
        >
          <div class="grid grid-cols-1 gap-2 @3xl:grid-cols-2">
            <p class="text-highlighted">
              {{ t(`${KEY}.board.in_now`, { count: counts.in }, counts.in) }}
            </p>
            <UButton
              color="neutral"
              variant="outline"
              icon="i-lucide-list-checks"
              class="min-h-16 justify-center"
              :label="t(`${KEY}.board.attention`, { count: counts.attention }, counts.attention)"
              to="/huvela/team/time/attention"
            />
          </div>
          <ul
            role="list"
            class="flex flex-col"
          >
            <li
              v-for="row in data.rows"
              :key="row.relationshipId"
              class="flex min-h-16 flex-col gap-1 border-b border-default py-3 last:border-b-0"
            >
              <div class="flex flex-wrap items-center justify-between gap-2">
                <ULink
                  :to="`/huvela/team/time/${row.relationshipId}`"
                  class="font-medium text-highlighted"
                >
                  {{ row.name ?? t(`${KEY}.board.unnamed`) }}
                </ULink>
                <UBadge
                  :color="PRESENCE[row.presence].color"
                  :icon="PRESENCE[row.presence].icon"
                  variant="subtle"
                  :label="t(`${KEY}.presence.${row.presence}`)"
                />
              </div>
              <p class="text-sm text-muted">
                {{ expectation(row) }}
              </p>
              <p
                v-if="row.lastMarkAt"
                class="text-sm text-muted"
              >
                {{ t(`${KEY}.board.last_mark`, { time: time(row, row.lastMarkAt) }) }}
              </p>
              <p
                v-if="row.lateSeconds > 0"
                class="text-sm text-warning"
              >
                {{ t(`${KEY}.board.late`, { minutes: Math.round(row.lateSeconds / 60) }) }}
              </p>
              <p
                v-if="row.attention > 0"
                class="text-sm text-warning"
              >
                {{ t(`${KEY}.board.days_attention`, { count: row.attention }, row.attention) }}
              </p>
            </li>
          </ul>
        </div>
      </template>
    </HuvelaRegion>
  </ImansPage>
</template>

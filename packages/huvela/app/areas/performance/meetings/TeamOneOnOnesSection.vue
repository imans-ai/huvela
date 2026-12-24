<script setup lang="ts">
/**
 * The 1:1s section of My team › Growth (`/huvela/team/growth`): each direct report today with their
 * series (cadence, last Meeting held, next one, a "no 1:1 in 60 days" mark) or a "Start 1:1"
 * action; then the series further down the line, as a manager above sees them: dates and cadence
 * only, never content. Rows of at least 64px, one column, no table; health is a label and an icon,
 * never a colour alone.
 */
import { computed, ref } from 'vue';
import { useMyTeam } from '../../people';
import { HuvelaRegion } from '../../../kernel/screens';
import { useTimeFormat } from '../../../kernel/time';
import { useCadenceHealth, useMySeries } from './queries';
import StartSeriesForm from './StartSeriesForm.vue';
import type { CadenceHealth, HealthView, SeriesSummary } from './types';

const { t } = useI18n();
const format = useTimeFormat();
const team = useMyTeam();
const mine = useMySeries();
const below = useCadenceHealth('team');

const starting = ref(false);
const startWith = ref<{ relationshipId: string; name: string } | null>(null);

const ROW = 'group flex min-h-16 items-center gap-4 rounded-md border border-default bg-default p-4 hover:border-accented hover:bg-elevated/50 focus-visible:ring-2 focus-visible:ring-primary focus-visible:outline-none motion-safe:transition-colors';

const HEALTH_ICON: Record<CadenceHealth, string> = { healthy: 'i-lucide-circle-check', stale: 'i-lucide-clock-alert', not_started: 'i-lucide-hourglass' };

/** The live manager series with each report, by Person. */
const seriesByPerson = computed(() => {
  const found = new Map<string, SeriesSummary>();
  for (const row of mine.data ?? []) {
    if (row.kind === 'manager_report' && row.initiator && row.state !== 'ended') found.set(row.counterpart.personId, row);
  }
  return found;
});

const reports = computed(() => (team.data?.reports ?? []).map(report => ({ report, series: seriesByPerson.value.get(report.personId) ?? null })));

/** The series below the viewer's own: those they are not in. */
const further = computed(() => {
  const own = new Set((mine.data ?? []).map(row => row.id));
  return (below.data ?? []).filter(row => !own.has(row.seriesId));
});

function healthText(health: HealthView): string {
  const last = health.lastHeldOn ? t('huvela.performance.meetings.health.last_held', { date: format.date(health.lastHeldOn) }) : t('huvela.performance.meetings.health.never_held');
  const next = health.nextOn ? ` · ${t('huvela.performance.meetings.list.next', { date: format.date(health.nextOn) })}` : '';
  return `${last}${next}`;
}

async function onStarted(seriesId: string): Promise<void> {
  await mine.refresh();
  await navigateTo(`/huvela/me/growth/one-on-ones/${seriesId}`);
}

function startFor(relationshipId: string, name: string | null): void {
  startWith.value = { relationshipId, name: name ?? t('huvela.performance.meetings.team.unnamed') };
  starting.value = true;
}
</script>

<template>
  <section
    class="flex flex-col gap-3"
    aria-labelledby="team-growth-one-on-ones"
  >
    <h2
      id="team-growth-one-on-ones"
      class="font-heading text-lg font-semibold text-highlighted"
    >
      {{ t('huvela.performance.meetings.team.heading') }}
    </h2>
    <HuvelaRegion
      :query="team"
      :empty="{ icon: 'i-lucide-users', title: t('huvela.performance.meetings.team.empty_title'), description: t('huvela.performance.meetings.team.empty_description') }"
    >
      <template #default>
        <p
          v-if="reports.length === 0"
          class="text-sm text-muted"
        >
          {{ t('huvela.performance.meetings.team.empty_description') }}
        </p>
        <ul
          v-else
          role="list"
          class="grid grid-cols-1 gap-3"
        >
          <li
            v-for="entry in reports"
            :key="entry.report.relationshipId"
          >
            <NuxtLink
              v-if="entry.series"
              :to="`/huvela/me/growth/one-on-ones/${entry.series.id}`"
              :class="ROW"
            >
              <UIcon
                name="i-lucide-messages-square"
                class="size-6 shrink-0 text-dimmed"
                aria-hidden="true"
              />
              <span class="min-w-0 flex-1">
                <span class="block font-heading text-base font-medium text-highlighted">
                  {{ entry.report.name ?? t('huvela.performance.meetings.team.unnamed') }}
                </span>
                <span class="mt-1 block text-sm text-muted">
                  {{ t(`huvela.performance.meetings.cadences.${entry.series.cadence}`) }}
                  <template v-if="entry.series.lastHeldOn">
                    · {{ t('huvela.performance.meetings.health.last_held', { date: format.date(entry.series.lastHeldOn) }) }}
                  </template>
                  <template v-if="entry.series.nextMeeting">
                    · {{ t('huvela.performance.meetings.list.next', { date: format.date(entry.series.nextMeeting.on) }) }}
                  </template>
                </span>
              </span>
              <UIcon
                name="i-lucide-chevron-right"
                class="size-5 shrink-0 text-dimmed"
                aria-hidden="true"
              />
            </NuxtLink>
            <div
              v-else
              :class="ROW"
            >
              <UIcon
                name="i-lucide-message-square-dashed"
                class="size-6 shrink-0 text-dimmed"
                aria-hidden="true"
              />
              <span class="min-w-0 flex-1">
                <span class="block font-heading text-base font-medium text-highlighted">
                  {{ entry.report.name ?? t('huvela.performance.meetings.team.unnamed') }}
                </span>
                <span class="mt-1 block text-sm text-muted">
                  {{ t('huvela.performance.meetings.team.no_series') }}
                </span>
              </span>
              <UButton
                icon="i-lucide-plus"
                color="neutral"
                variant="outline"
                :label="t('huvela.performance.meetings.team.start')"
                @click="startFor(entry.report.relationshipId, entry.report.name)"
              />
            </div>
          </li>
        </ul>
      </template>
    </HuvelaRegion>

    <HuvelaRegion :query="below">
      <template #default>
        <div
          v-if="further.length > 0"
          class="mt-4 flex flex-col gap-3"
        >
          <h3 class="font-heading text-base font-semibold text-highlighted">
            {{ t('huvela.performance.meetings.team.further_heading') }}
          </h3>
          <p class="text-sm text-muted">
            {{ t('huvela.performance.meetings.team.further_help') }}
          </p>
          <ul
            role="list"
            class="grid grid-cols-1 gap-3"
          >
            <li
              v-for="row in further"
              :key="row.seriesId"
              class="flex min-h-16 items-center gap-4 rounded-md border border-default bg-default p-4"
            >
              <UIcon
                :name="HEALTH_ICON[row.health.health]"
                class="size-6 shrink-0 text-dimmed"
                aria-hidden="true"
              />
              <span class="min-w-0 flex-1">
                <span class="block font-heading text-base font-medium text-highlighted">
                  {{ t('huvela.performance.meetings.team.pair', { manager: row.personA.displayName, report: row.personB.displayName }) }}
                </span>
                <span class="mt-1 block text-sm text-muted">
                  {{ t(`huvela.performance.meetings.cadences.${row.cadence}`) }} · {{ healthText(row.health) }}
                </span>
              </span>
              <UBadge
                :color="row.health.health === 'stale' ? 'warning' : 'neutral'"
                variant="subtle"
                :icon="HEALTH_ICON[row.health.health]"
                :label="t(`huvela.performance.meetings.health.states.${row.health.health}`)"
              />
            </li>
          </ul>
        </div>
      </template>
    </HuvelaRegion>

    <StartSeriesForm
      v-model:open="starting"
      :report="startWith"
      @started="onStarted"
    />
  </section>
</template>

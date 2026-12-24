<script setup lang="ts">
import { PersonAvatar } from '../../../kernel/people-port';
/**
 * "My team" (`/huvela/team`): who is where today, for the viewer's reports.
 *
 * - The coverage strip: a `SegmentedBar` of in, away and not yet started today. Choosing a segment
 *   (on the bar, or with the keyboard on its legend) filters the cards; choosing it again clears
 *   the filter. It shows who is away, never whether the team has enough people (that threshold was
 *   deferred).
 * - The cards, in reading order (reports by name, then the people coming by their first day).
 *   From `@3xl` the viewer sits in the middle of a grid and the cards fill the cells around, row by
 *   row, so the links are in the order a reader sees them; below `@3xl` the same cards are one
 *   column of large rows under the strip, and the viewer's own card is left out.
 * - A report's card opens the report's page. It shows how the viewer manages them, a whole-day
 *   absence in progress as "Away until …" with no reason (the server sends dates only), the last
 *   day on the team, who covers whom, an Acting Manager ahead, and the badges other groups add
 *   through `registerTeamBadge`. A person coming is a card with their first day and no link: their
 *   details are read from their first day only (ADR 0016 item 6).
 * - Below: the team summary and the blocks other areas contribute through `registerTeamBlock`, then
 *   the acting periods as a list, the twin of the viewer's card.
 *
 * A viewer linked to no Person sees why the page is empty and what HR must do; one who manages
 * nobody today sees "nothing here for you".
 */
import { useElementSize } from '@vueuse/core';
import { computed, ref } from 'vue';
import { HuvelaNothingForYou, HuvelaRegion } from '../../../kernel/screens';
import { useTimeFormat } from '../../../kernel/time';
import { type Segment, SegmentedBar } from '../../../kernel/visual';
import { teamBlocks } from '../frames';
import { teamBadges } from './badges';
import { useMyTeam } from './queries';
import { type CoverageSegment, type GridCell, cardsIn, coverageCounts, ringColumns, ringLayout, teamCards } from './team-picture';
import TeamSummaryBlock from './TeamSummaryBlock.vue';
import { type ActingPeriod, type MyTeam, type TeamAway, type TeamReport, sourceKey } from './types';

const { t } = useI18n();
const format = useTimeFormat();
const team = useMyTeam();
const badges = teamBadges();
const blocks = teamBlocks();

const segment = ref<string | null>(null);
const root = ref<HTMLElement | null>(null);
const { width } = useElementSize(root);

const LOOK: Readonly<Record<CoverageSegment, Pick<Segment, 'tone' | 'pattern'>>> = {
  in: { tone: 'chart-1' },
  away: { tone: 'chart-2', pattern: 'stripes' },
  not_started: { tone: 'chart-4', pattern: 'dots' },
};

const unknown = () => t('huvela.people.management.unknown_person');

function picture(data: MyTeam) {
  const cards = teamCards(data);
  const counts = coverageCounts(cards);
  const segments: Segment[] = (['in', 'away', 'not_started'] as const).map(key => ({
    key,
    label: t(`huvela.people.management.team.coverage.${key}`),
    count: counts[key],
    ...LOOK[key],
  }));
  const shown = cardsIn(cards, segment.value);
  const layout = ringLayout(shown.length, ringColumns(shown.length, width.value >= 1024));
  return { cards, segments, shown, layout };
}

const view = computed(() => (team.data ? picture(team.data) : null));

const empty = (data: MyTeam) => data.reports.length === 0 && data.incoming.length === 0 && data.acting.length === 0;

const cellStyle = (cell: GridCell | undefined) => (cell ? { gridRow: String(cell.row), gridColumn: String(cell.column) } : {});
const gridStyle = (columns: number) => ({ gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))` });

const subtitle = (report: TeamReport) => [report.job?.title, report.unit?.name].filter(Boolean).join(' · ');

function awayText(away: TeamAway): string {
  if (away.until === null) return t('huvela.people.management.team.card.away_open');
  const on = format.date(away.until);
  return away.untilIsEstimate ? t('huvela.people.management.team.card.away_until_estimate', { on }) : t('huvela.people.management.team.card.away_until', { on });
}

/** The acting periods in which this report will cover the viewer. */
const coversViewer = (data: MyTeam, report: TeamReport) =>
  data.acting.filter(period => period.role === 'covered' && period.holder.relationshipId === report.relationshipId);

const actingText = (period: ActingPeriod) => {
  const target = period.unit?.name ?? period.covered?.name ?? unknown();
  const from = format.date(period.from);
  const until = period.until ? format.date(period.until) : '';
  if (period.role === 'holding') return t('huvela.people.management.team.acting_holding', { target, from, until });
  return t('huvela.people.management.team.acting_covered', { name: period.holder.name ?? unknown(), from, until });
};
</script>

<template>
  <HuvelaRegion :query="team">
    <template #default="{ data }">
      <ImansEmptyState
        v-if="!data.linked"
        icon="i-lucide-link-2-off"
        :heading-level="2"
        :title="t('huvela.people.management.team.not_linked.title')"
        :description="t('huvela.people.management.team.not_linked.description')"
      />
      <HuvelaNothingForYou
        v-else-if="empty(data)"
        :title="t('huvela.people.management.team.nobody.title')"
        :description="t('huvela.people.management.team.nobody.description')"
      />
      <div
        v-else
        ref="root"
        class="@container flex flex-col gap-8"
      >
        <section
          v-if="view"
          class="flex flex-col gap-4"
        >
          <ImansSectionHeader
            :title="t('huvela.people.management.team.reports', { count: data.reports.length }, data.reports.length)"
            :description="t('huvela.people.management.team.reports_description', { on: format.date(data.on) })"
          />
          <SegmentedBar
            v-model:active="segment"
            :label="t('huvela.people.management.team.coverage.label')"
            :segments="view.segments"
          />
          <p
            class="sr-only"
            aria-live="polite"
          >
            {{ t('huvela.people.management.team.filter_status', { shown: view.shown.length, total: view.cards.length }) }}
          </p>
          <ul
            v-if="view.shown.length > 0 || data.viewer"
            class="flex flex-col gap-2 @3xl:grid @3xl:gap-3"
            :style="gridStyle(view.layout.columns)"
            :aria-label="t('huvela.people.management.team.grid_label')"
          >
            <li
              v-if="data.viewer"
              class="hidden @3xl:flex"
              :style="cellStyle(view.layout.centre)"
            >
              <div class="flex min-h-16 w-full flex-col items-center justify-center gap-2 rounded-md border-2 border-primary bg-elevated p-4 text-center">
                <PersonAvatar
                  :person-id="data.viewer.personId"
                  :name="data.viewer.name ?? ''"
                  size="lg"
                  aria-hidden="true"
                />
                <span class="flex flex-col gap-1">
                  <span class="text-sm font-medium text-highlighted">{{ data.viewer.name ?? unknown() }}</span>
                  <span class="text-sm text-muted">
                    {{ t('huvela.people.management.team.card.you') }} · {{ t('huvela.people.management.team.card.reports', { count: data.reports.length }, data.reports.length) }}
                  </span>
                </span>
                <span
                  v-for="period in data.acting"
                  :key="period.appointmentId"
                  class="flex items-center gap-1 text-sm text-default"
                >
                  <UIcon
                    name="i-lucide-repeat"
                    class="size-4 shrink-0 text-muted"
                    aria-hidden="true"
                  />
                  {{ actingText(period) }}
                </span>
              </div>
            </li>
            <li
              v-for="(card, index) in view.shown"
              :key="card.key"
              class="flex"
              :style="cellStyle(view.layout.cells[index])"
            >
              <NuxtLink
                v-if="card.kind === 'report'"
                :to="`/huvela/team/${card.report.relationshipId}`"
                class="flex min-h-16 w-full items-start gap-3 rounded-md border border-default p-3 hover:bg-elevated focus-visible:outline-2 focus-visible:outline-primary"
              >
                <PersonAvatar
                  :person-id="card.report.personId"
                  :name="card.report.name ?? ''"
                  size="md"
                  aria-hidden="true"
                />
                <span class="flex min-w-0 flex-1 flex-col gap-1">
                  <span class="truncate text-sm font-medium text-highlighted">{{ card.report.name ?? unknown() }}</span>
                  <span
                    v-if="subtitle(card.report)"
                    class="truncate text-sm text-muted"
                  >{{ subtitle(card.report) }}</span>
                  <span
                    v-if="card.report.away"
                    class="flex items-center gap-1 text-sm text-highlighted"
                  >
                    <UIcon
                      name="i-lucide-calendar-off"
                      class="size-4 shrink-0"
                      aria-hidden="true"
                    />
                    {{ awayText(card.report.away) }}
                  </span>
                  <span
                    v-if="card.report.leavingOn"
                    class="flex items-center gap-1 text-sm text-default"
                  >
                    <UIcon
                      name="i-lucide-log-out"
                      class="size-4 shrink-0"
                      aria-hidden="true"
                    />
                    {{ t('huvela.people.management.team.card.leaving', { on: format.date(card.report.leavingOn) }) }}
                  </span>
                  <span
                    v-for="period in coversViewer(data, card.report)"
                    :key="period.appointmentId"
                    class="flex items-center gap-1 text-sm text-default"
                  >
                    <UIcon
                      name="i-lucide-repeat"
                      class="size-4 shrink-0"
                      aria-hidden="true"
                    />
                    {{ t('huvela.people.management.team.card.acting_for_you', { from: format.date(period.from), until: period.until ? format.date(period.until) : '' }) }}
                  </span>
                  <span class="flex flex-wrap gap-1">
                    <UBadge
                      color="neutral"
                      variant="subtle"
                      :label="t(sourceKey(card.report.source))"
                    />
                    <UBadge
                      v-if="card.report.coveredBy"
                      color="info"
                      variant="subtle"
                      :label="t('huvela.people.management.team.covered_by', { name: card.report.coveredBy.name ?? unknown() })"
                    />
                    <UBadge
                      v-if="card.report.covering"
                      color="info"
                      variant="subtle"
                      :label="t('huvela.people.management.team.covering', { name: card.report.covering.name ?? unknown() })"
                    />
                    <component
                      :is="badge.component"
                      v-for="badge in badges"
                      :key="badge.id"
                      :relationship-id="card.report.relationshipId"
                    />
                  </span>
                </span>
                <UIcon
                  name="i-lucide-chevron-right"
                  class="size-5 shrink-0 self-center text-muted"
                  aria-hidden="true"
                />
              </NuxtLink>
              <div
                v-else
                class="flex min-h-16 w-full items-start gap-3 rounded-md border border-dashed border-accented p-3"
              >
                <PersonAvatar
                  :person-id="card.incoming.personId"
                  :name="card.incoming.name ?? ''"
                  size="md"
                  aria-hidden="true"
                />
                <span class="flex min-w-0 flex-1 flex-col gap-1">
                  <span class="truncate text-sm font-medium text-highlighted">{{ card.incoming.name ?? unknown() }}</span>
                  <span class="flex items-center gap-1 text-sm text-default">
                    <UIcon
                      name="i-lucide-user-plus"
                      class="size-4 shrink-0"
                      aria-hidden="true"
                    />
                    {{ t('huvela.people.management.team.card.starts', { on: format.date(card.incoming.startsOn) }) }}
                  </span>
                  <span class="text-sm text-muted">{{ t('huvela.people.management.team.card.not_started') }}</span>
                </span>
              </div>
            </li>
          </ul>
          <p
            v-if="view.shown.length === 0"
            class="text-sm text-muted"
          >
            {{ t('huvela.people.management.team.filtered_empty') }}
          </p>
        </section>

        <template v-if="data.reports.length > 0">
          <TeamSummaryBlock />
          <component
            :is="block.component"
            v-for="block in blocks"
            :key="block.id"
          />
        </template>

        <section
          v-if="data.acting.length > 0"
          class="flex flex-col gap-3"
        >
          <ImansSectionHeader
            :title="t('huvela.people.management.team.acting')"
            :description="t('huvela.people.management.team.acting_description')"
          />
          <ul class="flex flex-col divide-y divide-default rounded-md border border-default">
            <li
              v-for="period in data.acting"
              :key="period.appointmentId"
              class="flex min-h-16 flex-wrap items-center justify-between gap-2 p-3"
            >
              <span class="text-sm text-highlighted">{{ actingText(period) }}</span>
              <UBadge
                :color="period.current ? 'success' : 'neutral'"
                variant="subtle"
                :label="t(period.current ? 'huvela.people.management.team.acting_now' : 'huvela.people.management.team.acting_upcoming')"
              />
            </li>
          </ul>
        </section>
      </div>
    </template>
  </HuvelaRegion>
</template>

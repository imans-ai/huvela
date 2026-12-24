/**
 * Operation group `meetings` of the `performance` area, client side, re-exported by the area's
 * client entry (`app/areas/performance/index.ts`). Never imports `server/`; the wire types mirror
 * its routes (`types.ts`).
 *
 * - Reads: `useMySeries`, `useSeries(seriesId)` (`useSeries` of "Module map"), `useMeeting(meetingId)`,
 *   `useCadenceHealth(scope)`.
 * - Commands: `useStartSeries`, `useSeriesCommands(seriesId)` (accept, end, plan, action items,
 *   handover, share), `useMeetingCommands(meetingId)` (agenda, Shared Notes, Author Note, state),
 *   `useMeetingCalendarFile` (the `.ics` download).
 * - Components: `MeetingWorkspace` (one Meeting as the viewer's role sees it), `OneOnOnesSection`
 *   (For me › Growth), `TeamOneOnOnesSection` (My team › Growth), `StartSeriesForm`,
 *   `PlanMeetingForm`, `SeriesProposalActions`.
 * - The Growth pages' frame: `registerGrowthSection` / `growthSections(lens)`; this group registers
 *   the 1:1 sections of both pages.
 */
import { registerGrowthSection } from './growth';
import OneOnOnesSection from './OneOnOnesSection.vue';
import TeamOneOnOnesSection from './TeamOneOnOnesSection.vue';

registerGrowthSection({ lens: 'me', id: 'performance.one_on_ones', order: 20, component: OneOnOnesSection });
registerGrowthSection({ lens: 'team', id: 'performance.one_on_ones', order: 20, component: TeamOneOnOnesSection });

export { growthSections, registerGrowthSection } from './growth';
export type { GrowthLens, GrowthSection } from './growth';
export {
  useCadenceHealth, useMeeting, useMeetingCalendarFile, useMeetingCommands, useMySeries, useSeries, useSeriesCommands, useStartSeries,
} from './queries';
export type { StartSeriesState } from './queries';
export { CADENCES as SERIES_CADENCES, SERIES_KINDS } from './types';
export type {
  ActionItemState, ActionItemView, AgendaItemView, AgendaReferenceKind, Cadence, CadenceHealth, CadenceRow, EndReason, HandoverView, HealthView, MeetingDate, MeetingState,
  MeetingView, SeriesKind, SeriesPerson, SeriesRole, SeriesState, SeriesSummary, SeriesView, SharedMeeting,
} from './types';
export { default as MeetingWorkspace } from './MeetingWorkspace.vue';
export { OneOnOnesSection, TeamOneOnOnesSection };
export { default as StartSeriesForm } from './StartSeriesForm.vue';
export { default as PlanMeetingForm } from './PlanMeetingForm.vue';
export { default as SeriesProposalActions } from './SeriesProposalActions.vue';

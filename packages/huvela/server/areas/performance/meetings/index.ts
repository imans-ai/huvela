/**
 * Operation group `meetings` of the `performance` area, server side:
 * 1:1 Series, Meetings, agenda, Shared Notes, Author Notes, action items and the
 * handover after a change of reporting line. Re-exported by the area's entry point.
 *
 * - Commands: `startSeries`, `acceptSeries`, `endSeries`, `planMeeting`, `saveAgendaItem`,
 *   `saveSharedNotes`, `saveAuthorNote`, `setMeetingState`, `saveActionItem`, `writeHandoverNote`,
 *   `shareHistory`.
 * - Queries: `mySeries`, `series`, `meeting`, `cadenceHealth`, `icsFor`.
 * - The port served to `learning.mentoringSeries`: `openMentorSeries`, `endMentorSeries` (called
 *   inside `learning`'s own command).
 * - The end of a manager series is a reaction to `people.management.changed.v1`, not a command
 *   (`registerMeetings`, from the composition file).
 *
 * Hidden: who reaches a series and in which role (participants through the Involvement Rule
 * `performance.series_participant`, managers above and HR seeing dates and cadence only), Author
 * Notes read as self-only records, cadence and the next Meeting, carry-over to the successor
 * series, the 30 days of the outgoing manager, the shared history by the report's consent.
 */
export { SERIES_PARTICIPANT_CLASSES, SERIES_PARTICIPANT_RULE, seriesKind as oneOnOneSeriesKind } from './common';
export { seriesParticipantMembers } from './access';
export type { SeriesRole } from './access';
export {
  ACTION_ITEM_STATES, AGENDA_REFERENCE_KINDS, AUTHOR_NOTES_GRACE_DAYS, CADENCES, END_REASONS, MEETING_STATES, SERIES_KINDS, SERIES_STATES, STALE_AFTER_DAYS,
} from './domain/series';
export type { ActionItemState, AgendaReferenceKind, Cadence, CadenceHealth, EndReason, MeetingState, SeriesKind, SeriesState } from './domain/series';
export {
  acceptSeries, endMentorSeries, endSeries, openMentorSeries, reconcileManagerSeries, shareHistory, startSeries, writeHandoverNote,
} from './series';
export type { ManagerChangeReport, OpenMentorSeriesInput, SeriesChanged, StartSeriesInput } from './series';
export { planMeeting, saveActionItem, saveAgendaItem, saveAuthorNote, saveSharedNotes, setMeetingState } from './meetings';
export type { ActionItemInput, AgendaItemInput, MeetingChanged, PlanMeetingInput } from './meetings';
export { cadenceHealth, icsFor, meeting, mySeries, series } from './reads';
export type {
  ActionItemView, AgendaItemView, CadenceRow, HandoverView, HealthView, MeetingDate, MeetingView, SeriesPerson, SeriesSummary, SeriesView, SharedMeeting,
} from './reads';
export { managerSeriesCheck } from './reactions';
export { registerMeetings } from './registration';
export * as meetingsInputs from './inputs';

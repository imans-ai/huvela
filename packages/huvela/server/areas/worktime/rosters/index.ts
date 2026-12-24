/**
 * Operation group `rosters` of the `worktime` area, server side: Rosters of an Establishment and
 * its Crews, immutable Roster Versions and their Planned Shifts (`work`, `standby` or `rest`).
 * Re-exported by the area's entry point.
 *
 * - Commands: `saveRoster` (a roster and its draft; painting changes the draft only) and
 *   `publishRoster` (one transaction: the pack's `validateRoster` and the core's checks, an
 *   immutable version, a notification to each affected worker, the affected days dirtied).
 * - Reads: `rosters` and `roster` (the planner's list and grid, through the access kernel under
 *   `huvela.rosters.plan`), `previewPublication` (the publish screen's diff and findings),
 *   `rosterVersions` (the history) and `myRoster` (the worker's days and, when the Crew allows it,
 *   the Crew's published roster).
 * - Ports (`ports.ts`): the `worktime.rosters` pack port and the reason-free constraint registry
 *   `registerRosterConstraintSource`.
 * - Wiring: `registerRosters` (the subject kind, the port, the capabilities, the notification, the
 *   Planned Shift source of the Expected Day and the `late_roster_change` finding).
 *
 * Hidden: Crew membership by date from the Arrangement, the template version a painted shift
 * pins, the diff against the version in force and the notice window, the week before the roster
 * that rest and consecutive days read, the lock that keeps two publications from placing one
 * person twice, overriding a hard block with a reason, which days to recompute.
 */
export { saveRoster, writeRoster } from './drafts';
export type { AdHocSegmentInput, DraftShiftInput, SaveRosterInput } from './drafts';
export { DEFAULT_NOTICE_DAYS, previewPublication, publishRoster, writePublication } from './publish';
export type { PublicationPreview, PublishResult, PublishRosterInput } from './publish';
export { myRoster, roster, rosterVersions, rosters } from './reads';
export type {
  CrewRosterRow, MyRosterDay, MyRosterRelationship, MyRosterView, RosterCell, RosterMemberRow, RosterSummary, RosterTemplate, RosterVersionSummary, RosterView,
} from './reads';
export { MAX_ROSTER_DAYS, MY_ROSTER_PAGE, rosterKind } from './kinds';
export { rosterPublished, rosterPublishedType } from './notices';
export { registerRosters } from './registration';
export { registerRosterConstraintSource, rostersPort } from './ports';
export type { RosterConstraint, RosterConstraintSource, RosterFinding, RosterRules } from './ports';
export type { DraftShift, RosterChange } from './schema';
export * as rostersInputs from './inputs';

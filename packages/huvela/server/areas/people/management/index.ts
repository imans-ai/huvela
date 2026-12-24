/**
 * Operation group `management` of the `people` area, server side: who the manager is (ADR 0016),
 * re-exported by the area's entry point.
 *
 * - Commands: `appointHead`, `appointActing`, `endAppointment`; `previewAppointment` gives the same
 *   checks and the access diff without writing. The appointing actor is recorded and is never the
 *   appointee.
 * - The one function: `managerOf(ctx, { relationshipId, date, level? })` → the manager
 *   relationship or none, how it was found (`explicit`, `unit_head`, `inherited`, `acting`, `none`)
 *   and the substantive holder; `managersByLevel`; `reports(ctx, { relationshipId, date, depth? })`
 *   (ids and a query predicate); `unitMembers`, `unitHeadOf`.
 * - The graph validity the Reporting Line fact group delegates to: `reportingGraphIssues` in
 *   `./graph.ts`, internal to the area (a cycle over the whole interval, under the lock).
 * - `peoplePortAdapter`: the `people` adapter of the people port, complete; registered from the
 *   group's composition file in every environment. Its predicate builders are the two population
 *   predicates the access module uses (reporting line and units with descendants, as of today).
 * - Screens: `myTeam`, `teamMember`, `unitManagement`, `teamSummary`.
 * - `registerTeamSummarySource({ key, permission?, order?, count(ctx, { relationshipIds, date })
 *   })`: another area adds a count and a link to the summary on "My team", from its composition
 *   file. `count` gets the team "My team" lists today and returns `{ labelKey, count, to }` or
 *   `null`; counts only, of what the viewer may already open on the source's own page. Who the team
 *   is, and the date, are this group's. Event `people.management.changed.v1`; Notifications to
 *   managers; due work `people.actingEnding` and `people.managerMissing`; the people list's
 *   "manager missing" worklist.
 *
 * Hidden: the walk up the tree; an Acting Manager taking precedence over the substantive holder for
 * the period; the derived projection with validity intervals, rebuilt on write and never
 * authoritative; authority as of today; the cycle check over the whole interval and the
 * organisation-design lock it runs under. Never exposed: authority from a future-dated row, any
 * right for a Dotted-line Manager, a Substitute or a Contract Coordinator, silent reassignment when
 * a manager leaves, a self-appointment.
 */
export { appointActing, appointHead, endAppointment, previewAppointment } from './appointments';
export type {
  AccessDiff, AppointActingInput, AppointHeadInput, AppointmentPreview, AppointmentProposal, AppointmentResult, AppointmentView, DiffEntry, DiffManager,
  EndAppointmentInput,
} from './appointments';
export { managerOf, managersByLevel, reports, unitHeadOf, unitMembers } from './resolve';
export type { ManagerView, ReportsView } from './resolve';
export { peoplePortAdapter } from './adapter';
export { myTeam, teamMember, unitManagement } from './team';
export { teamSummary } from './summary';
export type { TeamSummaryItem, TeamSummaryView } from './summary';
export { registerTeamSummarySource, teamSummarySources } from './ports';
export type { TeamSummaryCount, TeamSummarySource } from './ports';
export type { ActingPeriod, IncomingReport, MyTeamView, Named, TeamAway, TeamMemberView, TeamReport, TeamViewer, UnitAppointment, UnitManagementView } from './team';
export { managementChanged } from './events';
export { actingEndingWork, managerMissingWork } from './work';
export { MANAGER_MISSING } from './list';
export { actingEndingType, actingStartedType, reportIncomingType, reportLeavingType } from './notices';
export { appointmentKind } from './kinds';
export { APPOINTMENT_ROLES, MANAGER_SOURCES } from './domain/graph';
export type { AppointmentRole, ManagerSource } from './domain/graph';
export { registerManagement } from './registration';
export * as managementInputs from './inputs';

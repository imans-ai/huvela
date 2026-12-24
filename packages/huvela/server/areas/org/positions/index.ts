/**
 * Operation group `positions` of the `org` area, server side (ADR 0017): optional Positions,
 * headcount slots with a unit, a Job, an Establishment and a capacity that exist whether or not
 * someone holds them. Re-exported by the area's entry point. Position management is an Organization
 * setting, off by default; in both modes every reader reads only the Assignment.
 *
 * Commands
 * - `enablePositions`: switches position management on and backfills one Position per current
 *   placement, which the people area links to its Assignments (through `org.positionHolders`).
 *   Idempotent.
 * - `savePosition`: create a Position or save a version of one (number, title, unit, Job,
 *   Establishment, capacity in full-time equivalents, state `planned | open | frozen | closed`,
 *   handover overlap date), as a Change or a Correction. Changing the unit or the Job of a filled
 *   Position writes a Movement per holder in the same transaction; closing one in use is refused.
 * - `createPlannedPositions`: one `planned` Position per People Budget line (unit, Job, Legal
 *   Entity, full-time equivalents, month), keeping the budget version and line as opaque references;
 *   idempotent per line, refused while position management is off (ADR 0164, O3).
 *
 * Queries
 * - `listPositions` (the Positions page), `getPosition`, `resolvePositions(ctx, { on, positionIds })`,
 *   `positionChoices` (the Position picker) and `vacantPositions` (the org chart's vacancies, shown
 *   only to HR and managers).
 * - `positionManagementOn(ctx)`: whether the setting is on.
 * - `checkPositionHold`: whether a relationship may hold a Position over an interval, and the unit
 *   and Job its Assignment then mirrors: the people area's Assignment fact group asks it.
 *
 * Ports (in `./ports.ts`): `registerPositionHolders`, which the people area answers. Event:
 * `orgPositionChanged` (`org.position.changed.v1`). The `org.usage` answer for Positions
 * (`positionUsage`) and the import sheet (`positionsSheet`) are registered from the composition file.
 *
 * Hidden: the equality between a Position and its holders' Assignments, capacity and overlap
 * arithmetic, "filled" derived from Assignments, the backfill and its link step. Never exposed: a
 * person's unit or Job read from a Position, a stored "filled" flag, a manager on a Position, a
 * per-unit setting, a headcount counted over Positions.
 *
 * `orgPosition` is exported only as the target of the Assignment's foreign key (`people_assignment.
 * position_id`); nothing outside this group reads or writes it.
 */
export { POSITION_STATES, orgPosition } from './schema';
export type { PositionState } from './schema';
export { POSITION_CHANGES, getPosition, orgPositionChanged, positionManagementOn, resolvePositions, savePosition } from './positions';
export type { HoldingSpan, PositionDetail, PositionHistoryRow, PositionInput, PositionValue, PositionView, ResolvedPosition } from './positions';
export { checkPositionHold, listPositions, positionChoices, positionUsage, vacantPositions } from './hold';
export type { HoldCheck, HoldIssue, PositionChoice, PositionChoices, PositionList } from './hold';
export { enablePositions } from './backfill';
export type { BackfillResult } from './backfill';
export { PLANNED_POSITIONS_MAX_LINES, createPlannedPositions } from './planned';
export type { PlannedPositionLine, PlannedPositions, PlannedPositionsInput } from './planned';
export { fteUnits } from './domain/capacity';
export { registerPositionHolders } from './ports';
export type { PositionHolders, PositionHolding, PositionLink, UnlinkedAssignment } from './ports';
export { POSITIONS_SHEET, positionsSheet } from './sheet';
export { registerOrgPositions } from './registration';
export * as orgPositionInputs from './inputs';

/**
 * Operation group `relationships/placement` of the `people` area, server side: where a relationship
 * sits (ADR 0015 item 1, ADR 0016 items 2 and 7), re-exported by the area's entry point.
 *
 * - Four fact groups registered with the relationship core's registry, so a hire writes them and
 *   later Movements change them: `work_setting` (Establishment, Work Location, arrangement),
 *   `assignment` (unit, Job, optional Function), `cost_allocation` (Cost Centres and shares adding
 *   up to 1, copied from the unit's default when a Movement omits them) and `reporting_line`
 *   (`unit_head` or `explicit` with a named manager relationship, and Dotted-line Managers). Their
 *   values go in through the `facts` slot of a draft; `facts` reads them back.
 * - Screens: `placementOf` (the four groups of a Person's relationships with their history, through
 *   the access module) and `managerCandidates` (the manager picker).
 * - `placementUsage`: the answer to `org.usage` (whether an assignment or a Cost Allocation points
 *   at a unit, Job or Cost Centre on or after a date).
 * - `placementPeoplePort`: the people-port operations this group answers (`workSetting` for
 *   `structure.employmentContext`, `unitsOf`, `inUnitsWhere`), for the area's people-port adapter.
 *
 * Hidden: validity of each reference on the effective date and over the row's interval; which
 * module answers for a unit, Job, Cost Centre, Establishment or Work Location; the copy of the
 * unit's default allocation; the Organization's default reporting mode; the graph validity of a
 * Reporting Line (the `management` group's).
 */
export { ASSIGNMENT_GROUP, COST_ALLOCATION_GROUP, REPORTING_LINE_GROUP, WORK_SETTING_GROUP } from './fact-groups';
export type {
  AssignmentFact, AssignmentInput, CostAllocationFact, CostAllocationInput, ReportingLineFact, ReportingLineInput, WorkSettingFact, WorkSettingInput,
} from './fact-groups';
export { managerCandidates, placementOf, placementPeoplePort } from './reads';
export type {
  AssignmentValue, CostAllocationValue, ManagerCandidate, PlacementEntry, PlacementGroupView, PlacementRef, PlacementRelationshipView, PlacementView, ReportingLineValue,
  WorkSettingValue,
} from './reads';
export { placementUsage } from './usage';
export { registerRelationshipsPlacement } from './registration';
export {
  COST_CENTRE_FILTER, ESTABLISHMENT_COLUMN, ESTABLISHMENT_FILTER, JOB_COLUMN, JOB_FILTER, MANAGER_COLUMN, UNIT_COLUMN, UNIT_FILTER,
} from './list';
export type { PlacementCell } from './list';
export * as placementInputs from './inputs';

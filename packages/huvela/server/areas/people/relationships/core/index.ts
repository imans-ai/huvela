/**
 * Operation group `relationships/core` of the `people` area, server side: the Employment
 * Relationship (ADR 0014; ADR 0015 item 1), re-exported by the area's entry point.
 *
 * - Commands: `draftRelationship` (the record and its `hire` Movement in draft, with findings and
 *   the pack's review), `confirmRelationship` (the direct HR hire: Registration Number, primary
 *   Identifier, the hire applied), `cancelRelationship` (one that has not started),
 *   `correctRegistrationNumber` (its own Permission, a reason, the pack's veto) and
 *   `changeWorkContact`.
 * - Stable reads for other areas, each batched, each fact possibly `unknown` or `not_applicable`:
 *   `status` / `statuses`, `activeOn` (a SQL predicate), `traits` / `traitsMany`, `facts` /
 *   `factsMany`, `relationshipsOf`, `roles` / `rolesMany`. `status().away` is the whole-day
 *   `AbsenceRef` the absence overlay (registered by time off) answers for the viewer: no type.
 * - Reads of relationships nobody named yet, which apply the reader's population: `relationshipsIn`
 *   (the relationships of Legal Entities in force on a date) and `relationshipByNumber` (the
 *   relationship of a Registration Number).
 * - Screens: `employmentOf` (the Employment tab, through the access module) and `draftOptions`
 *   (what the draft form offers for a Legal Entity); `headcountByMonth` (active relationships at
 *   each month end of the last twelve, in the viewer's population) behind HR's Home card
 *   `people.headcount-trend`.
 * - `relationshipsPeoplePort`: the people-port operations this group answers, for the area's
 *   people-port adapter. Events `people.relationship.confirmed.v1`, `people.relationship.cancelled.v1`,
 *   `people.movement.applied.v1`; due work `people.startUnconfirmed` and `people.termEnding`.
 * - Movement reasons: `movementReasonOf` reads what a stored reason code means for a Legal Entity
 *   on a date (its class and the pack's `compensable_at_data_base` flag), the reading fact groups
 *   get as `context.reason` in `validate`; `movementReasonsOf` reads it for many Movements by id
 *   (`pay`'s Collective Adjustment). A group's `apply` and `correct` may write several rows
 *   (`FactGroupWrite`); the Movement records them all (`written`).
 * - Employment Merge Fields, registered with `documents`: `employment.registration_number`,
 *   `.kind`, `.start_date`, `.end_date`, `.job_title`, `.unit`, `.establishment`, `.weekly_hours`
 *   (with the kernel's `person.name` and `legal_entity.name`); read on today, the last day of an
 *   ended relationship or the first of one not started yet.
 * - No-show: `cancelRelationship` also cancels a confirmed relationship whose start has passed,
 *   within the pack's `noShowWindowDays` and when neither the people area (a Movement other than
 *   the hire applied) nor a `registerCancellationObjection` source objects; the Employment tab
 *   reads the window's last day as `noShowUntil`.
 * - The hand-over to `journeys`: `registerJourneyHandover` (ports), `handoverOptions` (which parts
 *   are registered) and `handOverHiring` (the new-person page opens a Hiring Case); the termination
 *   step's `handOverTermination` is in `./chains`.
 * - Internal to the area, for `movements`: the Movement core (`validateMovement`, `insertMovement`,
 *   `applyMovement` in `movements.ts`).
 *
 * Hidden: the status Timeline and the projected dates kept in step with it; number allocation and
 * its immutability; trait resolution; the rule that confirmation needs the primary Identifier;
 * Period Impacts of a retroactive start; the Movement behind a direct hire; which pack serves.
 */
export { cancelDraftForHiring, cancelRelationship, changeWorkContact, confirmRelationship, correctRegistrationNumber, draftRelationship, insertDraft, PERSONNEL_RECORD } from './relationships';
export type {
  CancelRelationshipInput, ChangeWorkContactInput, ConfirmRelationshipInput, ConfirmResult, CorrectRegistrationNumberInput, DraftRelationshipInput, DraftResult,
  RelationshipSummary,
} from './relationships';
export { activeOn, facts, factsMany, relationshipsOf, relationshipsPeoplePort, roles, rolesMany, status, statuses, traits, traitsMany, under18On } from './reads';
export type { FactsView, PersonRelationship, RelationshipStatus, TraitsView } from './reads';
export { relationshipByNumber, relationshipsIn } from './entity-reads';
export type { LegalEntityRelationship, NumberedRelationship, RelationshipByNumberInput, RelationshipReader, RelationshipsInInput } from './entity-reads';
export type { AbsenceCoverage, AbsenceRef } from './ports';
export { absenceOverlays } from './ports';
export { handOverHiring, handoverOptions } from './handover';
export type { HandOverHiringInput, HandoverOptions, HandoverView } from './handover';
export { headcountByMonth } from './headcount';
export type { HeadcountPoint, HeadcountTrend } from './headcount';
export { HEADCOUNT_TREND_CARD, headcountTrendCard } from './home';
export { draftOptions, employmentOf } from './employment';
export type { ContractTermsEntry, DraftOptions, EmploymentRelationshipView, EmploymentView, RelationshipCell } from './employment';
export type { ContractTermsFact, ContractTermsInput } from './fact-groups';
export type { MovementFinding } from './movements';
export { EMPLOYMENT_TAB, registerRelationshipsCore, relationshipEntity } from './registration';
export { useGenericRelationship } from './serving';
export { movementApplied, relationshipCancelled, relationshipConfirmed } from './events';
export { movementKind, relationshipKind } from './kinds';
export { startUnconfirmedWork, termEndingWork } from './work';
export { movementReason } from './catalogs';
export { registrationFormatsSetting, termEndingLeadDaysSetting } from './settings';
export { LEGAL_ENTITY_COLUMN, LEGAL_ENTITY_FILTER, STATUS_COLUMN, STATUS_FILTER, TERMS_ENDING, UNCONFIRMED_STARTS } from './list';
export { RECORD_STATES, RELATIONSHIP_STATES } from './domain/status';
export type { RecordState, RelationshipState } from './domain/status';
export { MOVEMENT_STATES, REASON_CLASSES } from './domain/movement-types';
export type { MovementReason, MovementState, ReasonClass } from './domain/movement-types';
export { movementReasonOf, movementReasonsOf } from './reasons';
export { employmentMergeFields } from './merge-fields';
export type { FactGroupWrite } from './ports';
export * as relationshipsInputs from './inputs';

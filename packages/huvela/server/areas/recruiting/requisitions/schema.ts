/**
 * Tables of operation group `requisitions` of the `recruiting` area, in the `huvela` schema (ADR
 * 0013), prefixed `recruiting_`. Re-exported by the area's `schema.ts`.
 *
 * - `recruiting_requisition`: a Hiring Requisition with the terms in force (the draft's while it
 *   was never authorised, the authorised revision's after), its state, the frozen flag, how it was
 *   authorised and the revision waiting for approval, if any.
 * - `recruiting_requisition_revision` (immutable): every submitted set of terms, with the reason of
 *   an amendment, what was material in it and the pay range snapshot taken when it was submitted.
 * - `recruiting_requisition_slot`: one authorised hire, with its FTE, the relationship it replaces
 *   and the offer that reserved or consumed it. Positions are not linked yet (see the group's entry
 *   point).
 * - `recruiting_slot_event` (immutable): every change of a Slot, which the metrics read.
 *
 * The requester and the hiring manager are Persons and the replaced relationship is an Employment
 * Relationship of the people area: referenced by id, without a foreign key, and classified
 * `employment`. The Legal Entity, Establishment, unit, Job and Cost Centre are checked through
 * their owners' entry points.
 */
import { boolean, index, integer, jsonb, text, unique } from 'drizzle-orm/pg-core';
import { classified, enumColumn, idColumn, instantColumn, localDateColumn, tenantTable } from '../../../db/schema/columns';
import { RELATIONSHIP_KINDS } from '../../../kernel/people-port';
import { SLOT_EVENT_KINDS, SLOT_STATES } from './domain/slots';
import { type MaterialChange, PAY_PERIODS, REQUISITION_KINDS } from './domain/terms';

export const REQUISITION_STATES = ['draft', 'pending_approval', 'returned', 'authorised', 'rejected', 'cancelled'] as const;
export type RequisitionState = (typeof REQUISITION_STATES)[number];

export const AUTHORISATION_MEANS = ['approval', 'direct'] as const;
export type AuthorisationMeans = (typeof AUTHORISATION_MEANS)[number];

/** The terms every requisition and revision carries. */
function termColumns() {
  return {
    legalEntityId: idColumn('legal_entity_id').notNull(),
    establishmentId: idColumn('establishment_id'),
    unitId: idColumn('unit_id').notNull(),
    jobId: idColumn('job_id').notNull(),
    kind: enumColumn('kind', REQUISITION_KINDS).notNull(),
    relationshipKind: enumColumn('relationship_kind', RELATIONSHIP_KINDS).notNull().default('employee'),
    costCentreId: idColumn('cost_centre_id'),
    slots: integer('slots').notNull(),
    /** Decimal text in `currency` per `pay_period` (exact values are stored as text). */
    budgetMin: text('budget_min'),
    budgetMax: text('budget_max'),
    currency: text('currency'),
    payPeriod: enumColumn('pay_period', PAY_PERIODS),
    standing: boolean('standing').notNull().default(false),
    validUntil: localDateColumn('valid_until'),
  };
}

export const recruitingRequisition = tenantTable('recruiting_requisition', {
  number: text('number').notNull(),
  title: text('title').notNull(),
  justification: text('justification'),
  ...termColumns(),
  requesterPersonId: classified(idColumn('requester_person_id'), 'employment'),
  requestedBy: text('requested_by').notNull(),
  hiringManagerPersonId: classified(idColumn('hiring_manager_person_id'), 'employment'),
  state: enumColumn('state', REQUISITION_STATES).notNull().default('draft'),
  frozen: boolean('frozen').notNull().default(false),
  frozenReason: text('frozen_reason'),
  /** The last revision written (0 for a draft never submitted). */
  currentRevision: integer('current_revision').notNull().default(0),
  /** The revision whose terms are in force once authorised. */
  authorisedRevision: integer('authorised_revision'),
  /** A revision of an authorised requisition waiting for approval; its terms are not in force yet. */
  pendingRevision: integer('pending_revision'),
  authorisationMeans: enumColumn('authorisation_means', AUTHORISATION_MEANS),
  authorisedBy: text('authorised_by'),
  authorisedAt: instantColumn('authorised_at'),
  approvalCaseId: idColumn('approval_case_id'),
  cancelledReason: text('cancelled_reason'),
  version: integer('version').notNull().default(1),
}, table => [
  unique('recruiting_requisition_number_unique').on(table.organizationId, table.number),
  index('recruiting_requisition_state_idx').on(table.organizationId, table.state),
]);

export const recruitingRequisitionRevision = tenantTable('recruiting_requisition_revision', {
  requisitionId: idColumn('requisition_id').notNull(),
  revision: integer('revision').notNull(),
  ...termColumns(),
  /** The material changes against the terms in force, as codes; empty for the first submission. */
  materialChanges: jsonb('material_changes').$type<readonly MaterialChange[]>().notNull(),
  amendmentReason: text('amendment_reason'),
  /** The pay range the `recruiting.payRange` port answered at submission, as it stood. */
  rangeReference: text('range_reference'),
  rangeVersion: text('range_version'),
  rangeMin: text('range_min'),
  rangeMax: text('range_max'),
  rangeCurrency: text('range_currency'),
  rangePayPeriod: enumColumn('range_pay_period', PAY_PERIODS),
  submittedBy: text('submitted_by').notNull(),
}, (table, { reference }) => [
  reference(table.requisitionId, recruitingRequisition),
  unique('recruiting_requisition_revision_unique').on(table.organizationId, table.requisitionId, table.revision),
]);

export const recruitingRequisitionSlot = tenantTable('recruiting_requisition_slot', {
  requisitionId: idColumn('requisition_id').notNull(),
  ordinal: integer('ordinal').notNull(),
  /** Full-time equivalents as decimal text; one hire is `1`. */
  fte: text('fte').notNull().default('1'),
  costCentreId: idColumn('cost_centre_id'),
  /** A Position of `org` once position management links Slots to Positions; opaque here. */
  positionId: idColumn('position_id'),
  /** The relationship the Slot replaces, with its Person and Legal Entity so the access module decides who may see it. */
  replacesRelationshipId: classified(idColumn('replaces_relationship_id'), 'employment'),
  replacesPersonId: classified(idColumn('replaces_person_id'), 'employment'),
  replacesLegalEntityId: idColumn('replaces_legal_entity_id'),
  state: enumColumn('state', SLOT_STATES).notNull().default('pending'),
  /** The offer (`offers` group) that reserved or consumed the Slot, or a past hire's reserved id. */
  offerId: idColumn('offer_id'),
  version: integer('version').notNull().default(1),
}, (table, { reference }) => [
  reference(table.requisitionId, recruitingRequisition),
  unique('recruiting_requisition_slot_ordinal_unique').on(table.organizationId, table.requisitionId, table.ordinal),
]);

export const recruitingSlotEvent = tenantTable('recruiting_slot_event', {
  slotId: idColumn('slot_id').notNull(),
  requisitionId: idColumn('requisition_id').notNull(),
  kind: enumColumn('kind', SLOT_EVENT_KINDS).notNull(),
  reason: text('reason'),
  at: instantColumn('at').notNull(),
  offerId: idColumn('offer_id'),
  recordedBy: text('recorded_by').notNull(),
}, (table, { reference }) => [
  reference(table.slotId, recruitingRequisitionSlot),
  index('recruiting_slot_event_requisition_idx').on(table.organizationId, table.requisitionId),
]);

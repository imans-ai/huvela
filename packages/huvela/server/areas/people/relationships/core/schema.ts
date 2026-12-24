/**
 * Tables of operation group `relationships/core` of the `people` area, in the `huvela` schema (ADR
 * 0013), prefixed `people_`. Re-exported by the area's `schema.ts`.
 *
 * - `people_relationship`: a Person's Employment Relationship with one Legal Entity, for life (ADR
 *   0004, ADR 0014). Its record state (`draft`, `confirmed`, `cancelled`), its Registration Number
 *   (unique per Legal Entity forever, immutable but for a permissioned correction), the projected
 *   start and end dates kept in step with the status Timeline for cheap predicates, the chain
 *   columns (used by the `chains` group), and the work contact. No stored "active" flag.
 * - `people_relationship_status`: the status Timeline: `active` from the start, `ended` from the
 *   day after the last day; every row's origin is a Movement or an Import Run.
 * - `people_contract_terms`: the contract-terms Timeline: Worker Category with its table version,
 *   contract type and pack subtype, planned end and extensions, contracted weekly hours and
 *   full-time equivalent (exact decimals as text), External Party, an intern's supervisor (a
 *   natural-person External Party) and the Contract Coordinator of a non-employee kind,
 *   service description and the pack's own fields.
 * - `people_movement`: every decision that changes a relationship's facts (ADR 0015), with the
 *   values by fact group, the rows it was based on, the pack review with its dataset pins and the
 *   references the `movements` groups fill (Approval Case, batch, corrected Movement), and the origin
 *   and a termination's route facts. Once applied it is immutable: a trigger
 *   refuses any update or delete but the one move to `cancelled`.
 *
 * The Legal Entity and the Import Run are another module's tables: their existence is checked
 * through those modules' entry points, so they carry no foreign key here.
 */
import { sql } from 'drizzle-orm';
import { check, foreignKey, index, integer, jsonb, text, unique } from 'drizzle-orm/pg-core';
import { classified, enumColumn, idColumn, instantColumn, localDateColumn, tenantTable } from '../../../../db/schema/columns';
import type { DatasetPin } from '../../../../kernel/country';
import type { Id } from '../../../../kernel/ids';
import type { LocalDate } from '../../../../kernel/time';
import { timelineTable } from '../../../../kernel/timeline';
import { peoplePerson } from '../../identity/persons/schema';
import { peopleExternalParty } from '../external/party-schema';
import { MOVEMENT_STATES, MOVEMENT_TYPES, type TerminationFacts } from './domain/movement-types';
import { RECORD_STATES, STATUS_VALUES } from './domain/status';
import { RELATIONSHIP_KINDS } from './domain/traits';
import { CONTRACT_TYPES, type MovementReview } from './ports';

const column = (name: string) => sql.identifier(name);

/** How a relationship follows its predecessor (ADR 0014 item 5). */
export const SUCCESSION_KINDS = ['rehire', 'group_transfer', 'succession', 'conversion'] as const;
export type SuccessionKind = (typeof SUCCESSION_KINDS)[number];

/** One extension of a fixed term: the planned end it moved to and the day it was agreed. */
export interface TermExtension {
  readonly until: LocalDate;
  readonly agreedOn: LocalDate;
}

/** The pack fields of the contract terms, keyed by pack code, with the schema version written. */
export type ContractPackData = Readonly<Record<string, { readonly version: number; readonly data: Readonly<Record<string, unknown>> }>>;

export const peopleRelationship = tenantTable('people_relationship', {
  personId: idColumn('person_id').notNull(),
  /** The Legal Entity, for life (ADR 0004). Checked through the structure module. */
  legalEntityId: idColumn('legal_entity_id').notNull(),
  ...classified({
    kind: enumColumn('kind', RELATIONSHIP_KINDS).notNull(),
    recordState: enumColumn('record_state', RECORD_STATES).notNull(),
    /** Allocated at confirmation, or typed; unique per Legal Entity forever. */
    registrationNumber: text('registration_number'),
    /** Projection of the status Timeline: the first day. */
    startDate: localDateColumn('start_date').notNull(),
    /** Projection of the status Timeline: the last day (inclusive); `null` while open-ended. */
    endDate: localDateColumn('end_date'),
    predecessorRelationshipId: idColumn('predecessor_relationship_id'),
    /** A predecessor outside Huvela, as text. */
    externalPredecessor: text('external_predecessor'),
    successionKind: enumColumn('succession_kind', SUCCESSION_KINDS),
    /** Seniority agreed on rehire or transfer; written by the hire Movement, changed only by Correction. */
    recognisedServiceFrom: localDateColumn('recognised_service_from'),
    confirmedAt: instantColumn('confirmed_at'),
    cancelledAt: instantColumn('cancelled_at'),
    cancelReason: text('cancel_reason'),
  }, 'employment'),
  ...classified({
    workEmail: text('work_email'),
    workPhone: text('work_phone'),
  }, 'directory'),
  version: integer('version').notNull().default(1),
}, (table, { reference }) => [
  reference(table.personId, peoplePerson),
  // A reference to the same table, composite with the Organization like every `reference()`.
  foreignKey({
    name: 'people_relationship_predecessor_relationship_id_fk',
    columns: [table.organizationId, table.predecessorRelationshipId],
    foreignColumns: [table.organizationId, table.id],
  }),
  unique('people_relationship_registration_unique').on(table.organizationId, table.legalEntityId, table.registrationNumber),
  check('people_relationship_end_check', sql`${column('end_date')} is null or ${column('end_date')} >= ${column('start_date')}`),
  index('people_relationship_person_idx').on(table.organizationId, table.personId),
  index('people_relationship_entity_idx').on(table.organizationId, table.legalEntityId, table.startDate),
]);

export const peopleMovement = tenantTable('people_movement', {
  relationshipId: idColumn('relationship_id').notNull(),
  ...classified({
    type: enumColumn('type', MOVEMENT_TYPES).notNull(),
    /** A code of the `people.movement_reason` Catalog. */
    reasonCode: text('reason_code'),
    effectiveDate: localDateColumn('effective_date').notNull(),
    state: enumColumn('state', MOVEMENT_STATES).notNull(),
    /** The values by fact-group code, absolute (never deltas). */
    changes: jsonb('changes').$type<Readonly<Record<string, unknown>>>().notNull().default({}),
    /** The row each group was in force with when the Movement was drafted (`null`: none). */
    basedOn: jsonb('based_on').$type<Readonly<Record<string, Id | null>>>().notNull().default({}),
    /** The Timeline rows each group wrote when the Movement was applied, by group code (a group may write several). */
    written: jsonb('written').$type<Readonly<Record<string, readonly Id[]>>>().notNull().default({}),
    review: jsonb('review').$type<MovementReview | null>(),
    pins: jsonb('pins').$type<readonly DatasetPin[]>().notNull().default([]),
    approvalCaseId: idColumn('approval_case_id'),
    batchId: idColumn('batch_id'),
    correctsMovementId: idColumn('corrects_movement_id'),
    appliedAt: instantColumn('applied_at'),
    /** The area a Movement was proposed from (its module folder) and that area's own reference. */
    originArea: text('origin_area'),
    originRef: text('origin_ref'),
    /** A termination's Modality, initiator and protection outcome, the facts its Request Type exports. */
    termination: jsonb('termination').$type<TerminationFacts | null>(),
  }, 'employment'),
  /** The Host User who asked for it. */
  requestedBy: classified(text('requested_by').notNull(), 'directory'),
  version: integer('version').notNull().default(1),
}, (table, { reference }) => [
  reference(table.relationshipId, peopleRelationship),
  foreignKey({
    name: 'people_movement_corrects_movement_id_fk',
    columns: [table.organizationId, table.correctsMovementId],
    foreignColumns: [table.organizationId, table.id],
  }),
  index('people_movement_relationship_idx').on(table.organizationId, table.relationshipId, table.effectiveDate),
]);

export const peopleRelationshipStatus = timelineTable('people_relationship_status', {
  status: classified(enumColumn('status', STATUS_VALUES).notNull(), 'employment'),
}, (table, { reference }) => [
  reference(table.subjectId, peopleRelationship),
  reference(table.movementId, peopleMovement),
]);

export const peopleContractTerms = timelineTable('people_contract_terms', {
  ...classified({
    workerCategory: text('worker_category').notNull(),
    workerCategoryVersion: text('worker_category_version'),
    contractType: enumColumn('contract_type', CONTRACT_TYPES).notNull(),
    contractSubtype: text('contract_subtype'),
    /** The last day of a fixed term (inclusive). */
    plannedEnd: localDateColumn('planned_end'),
    extensions: jsonb('extensions').$type<readonly TermExtension[]>().notNull().default([]),
    /** Exact decimal, as text (`44`, `37.5`). */
    weeklyHours: text('weekly_hours'),
    /** Exact decimal between 0 and 1, as text. */
    fullTimeEquivalent: text('full_time_equivalent'),
    /** The External Party: agency or provider, contractor company, school, training entity. */
    externalPartyId: idColumn('external_party_id'),
    /** An intern's supervisor at the school, a natural-person External Party. */
    supervisorPartyId: idColumn('supervisor_party_id'),
    /**
     * The Contract Coordinator of a contractor or an external worker: a relationship of the same
     * Legal Entity, recorded in place of a Reporting Line. Never a manager.
     */
    coordinatorRelationshipId: idColumn('coordinator_relationship_id'),
    serviceDescription: text('service_description'),
    packData: jsonb('pack_data').$type<ContractPackData>().notNull().default({}),
  }, 'employment'),
}, (table, { reference }) => [
  reference(table.subjectId, peopleRelationship),
  reference(table.movementId, peopleMovement),
  reference(table.externalPartyId, peopleExternalParty),
  reference(table.supervisorPartyId, peopleExternalParty),
  reference(table.coordinatorRelationshipId, peopleRelationship),
  index('people_contract_terms_end_idx').on(table.organizationId, table.plannedEnd),
  index('people_contract_terms_coordinator_idx').on(table.organizationId, table.coordinatorRelationshipId),
]);

/**
 * Tables of operation group `entitlements` of the `time-off` area, in the `huvela` schema (ADR 0013),
 * prefixed `time_off_`. Re-exported by the area's `schema.ts`.
 *
 * - `time_off_entitlement_lot`: one grant (ADR 0031): a policy cycle, a carry-over, an opening
 *   balance or a regime's period, with its earning period, the date it becomes available, its
 *   `use_by` deadline, the first day it can no longer be used (`expires_on`), its unit, state and
 *   provenance. Its key is unique per relationship and type, so a regime's lot keeps its identity
 *   when its dates move.
 * - `time_off_ledger_entry`: signed, immutable entries against a lot; the balance is derived from
 *   them. A generated entry carries an idempotency key; a reversal names the entry it reverses.
 * - `time_off_lot_reservation`: what a pending request holds on a lot (a reservation is not a
 *   ledger fact). Released or consumed, never deleted.
 * - `time_off_policy` and `time_off_policy_version` (immutable): a customer Leave Policy for one
 *   Absence Type, its audience and its versions built from the closed method set.
 * - `time_off_assignment_slot` and `time_off_policy_assignment` (a Timeline over the slot): the
 *   policy resolved for one relationship and one type on every date, an individual override, or a
 *   conflict between two matching policies (which assigns nothing).
 *
 * The relationships of a Legal Entity are read from the people area (`relationshipsIn`), never kept
 * here. The relationship, the Absence Type (types group), the Import Run and the request are other
 * modules' or groups' records: lots and entries keep their ids with no foreign key, and commands
 * check them through those entry points.
 */
import { sql } from 'drizzle-orm';
import { check, foreignKey, index, integer, jsonb, text, unique } from 'drizzle-orm/pg-core';
import { classified, enumColumn, idColumn, instantColumn, localDateColumn, tenantTable } from '../../../db/schema/columns';
import type { DatasetPin } from '../../../kernel/country';
import type { Id } from '../../../kernel/ids';
import { timelineTable } from '../../../kernel/timeline';
import { LEDGER_KINDS, LOT_SOURCES, LOT_STATES } from './domain/ledger';
import type { PolicyRules } from './domain/policy';
import type { Quantity } from './domain/quantity';
import { UNITS } from './domain/units';

const column = (name: string) => sql.identifier(name);

/** Who a policy applies to: every list empty means "anyone"; units include their descendants. */
export interface PolicyAudience {
  readonly legalEntityIds: readonly Id[];
  readonly establishmentIds: readonly Id[];
  readonly relationshipKinds: readonly string[];
  readonly workerCategories: readonly string[];
  readonly unitIds: readonly Id[];
}

/** How a lot's quantity was reached, line by line, for the explanation. */
export interface LotBasis {
  readonly lines: readonly { readonly key: string; readonly params?: Readonly<Record<string, string | number>> }[];
}

export const POLICY_STATES = ['draft', 'active', 'retired'] as const;
export const RESERVATION_STATES = ['active', 'consumed', 'released'] as const;
export const ASSIGNMENT_STATES = ['assigned', 'conflict', 'unassigned'] as const;
export const ASSIGNMENT_SOURCES = ['resolved', 'individual'] as const;

export const timeOffEntitlementLot = tenantTable('time_off_entitlement_lot', {
  relationshipId: idColumn('relationship_id').notNull(),
  personId: idColumn('person_id').notNull(),
  legalEntityId: idColumn('legal_entity_id').notNull(),
  absenceTypeCode: text('absence_type_code').notNull(),
  source: enumColumn('source', LOT_SOURCES).notNull(),
  /** Unique per relationship and type: `policy:<policy>:<cycle start>`, `carry:<policy>:<cycle start>`, `opening:<run>`, `regime:<code>:<sequence>`. */
  key: text('key').notNull(),
  policyId: idColumn('policy_id'),
  policyVersionId: idColumn('policy_version_id'),
  regimeCode: text('regime_code'),
  regimeSequence: integer('regime_sequence'),
  importRunId: idColumn('import_run_id'),
  ...classified({
    earnFrom: localDateColumn('earn_from').notNull(),
    earnTo: localDateColumn('earn_to').notNull(),
    availableFrom: localDateColumn('available_from').notNull(),
    useBy: localDateColumn('use_by'),
    /** The first day it can no longer be used; `null`: it does not expire. */
    expiresOn: localDateColumn('expires_on'),
    unit: enumColumn('unit', UNITS).notNull(),
    state: enumColumn('state', LOT_STATES).notNull(),
    stateReason: text('state_reason'),
    basis: jsonb('basis').$type<LotBasis>().notNull().default({ lines: [] }),
  }, 'time'),
  pins: jsonb('pins').$type<readonly DatasetPin[]>().notNull().default([]),
  version: integer('version').notNull().default(1),
}, table => [
  unique('time_off_entitlement_lot_key_unique').on(table.organizationId, table.relationshipId, table.absenceTypeCode, table.key),
  check('time_off_entitlement_lot_earning_check', sql`${column('earn_to')} >= ${column('earn_from')}`),
  index('time_off_entitlement_lot_relationship_idx').on(table.organizationId, table.relationshipId, table.absenceTypeCode),
  index('time_off_entitlement_lot_entity_idx').on(table.organizationId, table.legalEntityId, table.state),
]);

export const timeOffLedgerEntry = tenantTable('time_off_ledger_entry', {
  lotId: idColumn('lot_id').notNull(),
  relationshipId: idColumn('relationship_id').notNull(),
  personId: idColumn('person_id').notNull(),
  legalEntityId: idColumn('legal_entity_id').notNull(),
  ...classified({
    kind: enumColumn('kind', LEDGER_KINDS).notNull(),
    /** Signed exact decimal, as text, in the lot's unit. */
    quantity: text('quantity').$type<Quantity>().notNull(),
    effectiveOn: localDateColumn('effective_on').notNull(),
    reason: text('reason'),
  }, 'time'),
  absenceId: idColumn('absence_id'),
  absenceSegmentId: idColumn('absence_segment_id'),
  requestId: idColumn('request_id'),
  reversesEntryId: idColumn('reverses_entry_id'),
  /** `(relationship, policy, cycle, step)` and the like: the same key never posts twice. */
  idempotencyKey: text('idempotency_key'),
  importRunId: idColumn('import_run_id'),
  recordedBy: classified(text('recorded_by').notNull(), 'directory'),
}, (table, { reference }) => [
  reference(table.lotId, timeOffEntitlementLot),
  foreignKey({
    name: 'time_off_ledger_entry_reverses_entry_id_fk',
    columns: [table.organizationId, table.reversesEntryId],
    foreignColumns: [table.organizationId, table.id],
  }),
  unique('time_off_ledger_entry_idempotency_unique').on(table.organizationId, table.idempotencyKey),
  check('time_off_ledger_entry_quantity_check', sql`${column('quantity')} ~ '^-?[0-9]{1,9}(\\.[0-9]{1,4})?$'`),
  index('time_off_ledger_entry_lot_idx').on(table.organizationId, table.lotId, table.effectiveOn),
  index('time_off_ledger_entry_relationship_idx').on(table.organizationId, table.relationshipId),
  index('time_off_ledger_entry_request_idx').on(table.organizationId, table.requestId),
]);

export const timeOffLotReservation = tenantTable('time_off_lot_reservation', {
  lotId: idColumn('lot_id').notNull(),
  relationshipId: idColumn('relationship_id').notNull(),
  personId: idColumn('person_id').notNull(),
  legalEntityId: idColumn('legal_entity_id').notNull(),
  /** The request that holds it (requests group). */
  requestId: idColumn('request_id').notNull(),
  ...classified({
    quantity: text('quantity').$type<Quantity>().notNull(),
    /** The first date of the period it is for: the date the lot must be usable on. */
    startsOn: localDateColumn('starts_on').notNull(),
    state: enumColumn('state', RESERVATION_STATES).notNull(),
  }, 'time'),
  closedAt: instantColumn('closed_at'),
}, (table, { reference }) => [
  reference(table.lotId, timeOffEntitlementLot),
  index('time_off_lot_reservation_lot_idx').on(table.organizationId, table.lotId, table.state),
  index('time_off_lot_reservation_request_idx').on(table.organizationId, table.requestId, table.state),
]);

export const timeOffPolicy = tenantTable('time_off_policy', {
  /** The Organization's name for it, as typed. */
  name: text('name').notNull(),
  absenceTypeCode: text('absence_type_code').notNull(),
  state: enumColumn('state', POLICY_STATES).notNull(),
  currentVersion: integer('current_version').notNull().default(0),
  version: integer('version').notNull().default(1),
}, table => [
  index('time_off_policy_type_idx').on(table.organizationId, table.absenceTypeCode, table.state),
]);

export const timeOffPolicyVersion = tenantTable('time_off_policy_version', {
  policyId: idColumn('policy_id').notNull(),
  number: integer('number').notNull(),
  /** The open cycle it applies to starts on or before this date; closed cycles are never rewritten. */
  validFrom: localDateColumn('valid_from').notNull(),
  rules: jsonb('rules').$type<PolicyRules>().notNull(),
  audience: jsonb('audience').$type<PolicyAudience>().notNull(),
  note: text('note'),
  createdBy: classified(text('created_by').notNull(), 'directory'),
}, (table, { reference }) => [
  reference(table.policyId, timeOffPolicy),
  unique('time_off_policy_version_number_unique').on(table.organizationId, table.policyId, table.number),
]);

export const timeOffAssignmentSlot = tenantTable('time_off_assignment_slot', {
  relationshipId: idColumn('relationship_id').notNull(),
  personId: idColumn('person_id').notNull(),
  legalEntityId: idColumn('legal_entity_id').notNull(),
  absenceTypeCode: text('absence_type_code').notNull(),
}, table => [
  unique('time_off_assignment_slot_unique').on(table.organizationId, table.relationshipId, table.absenceTypeCode),
]);

export const timeOffPolicyAssignment = timelineTable('time_off_policy_assignment', {
  ...classified({
    state: enumColumn('state', ASSIGNMENT_STATES).notNull(),
    policyId: idColumn('policy_id'),
    /** Set by a person for this relationship; a later audience change leaves it alone. */
    override: enumColumn('override', ASSIGNMENT_SOURCES).notNull(),
    /** The policies that matched when the state is `conflict`. */
    conflictPolicyIds: jsonb('conflict_policy_ids').$type<readonly Id[]>().notNull().default([]),
  }, 'time'),
}, (table, { reference }) => [
  reference(table.subjectId, timeOffAssignmentSlot),
  reference(table.policyId, timeOffPolicy),
]);

/** balance adjustments and restorations (`./adjustments/schema.ts`). */
export * from './adjustments/schema';

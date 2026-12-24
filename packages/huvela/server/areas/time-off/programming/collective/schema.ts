/**
 * Tables of the Collective Absence part of operation group `programming`, in the `huvela` schema,
 * prefixed `time_off_`. Re-exported by the group's `schema.ts`.
 *
 * - `time_off_collective_absence`: a shutdown decided for a Legal Entity, some Establishments or
 *   some units, with its Absence Type and state (`draft → pending → approved → applied`, or
 *   `rejected`, `cancelled`), the Approval Case and the revision it decides, and the pack's review
 *   as it stood when it was sent. Organization data: no person in it but the preparer.
 * - `time_off_collective_period`: its periods, in order.
 * - `time_off_collective_member`: one row per relationship of the population frozen when it was
 *   applied, with its outcome (`included`, `excluded` with the pack's reason, `failed` with the
 *   refusal), the pack's answer for the member and the Absences written. Unique per Collective
 *   Absence and relationship, so applying again writes nobody twice.
 *
 * Relationships, Establishments, units and the Approval Case are checked through their modules,
 * with no foreign key.
 */
import { sql } from 'drizzle-orm';
import { boolean, check, index, integer, jsonb, text, unique } from 'drizzle-orm/pg-core';
import { classified, enumColumn, idColumn, instantColumn, localDateColumn, tenantTable } from '../../../../db/schema/columns';
import type { DatasetPin } from '../../../../kernel/country';
import type { Id } from '../../../../kernel/ids';
import type { CollectiveIssue } from './ports';

export const COLLECTIVE_SCOPES = ['legal_entity', 'establishments', 'units'] as const;
export type CollectiveScope = (typeof COLLECTIVE_SCOPES)[number];

export const COLLECTIVE_STATES = ['draft', 'pending', 'approved', 'applied', 'rejected', 'cancelled'] as const;
export type CollectiveState = (typeof COLLECTIVE_STATES)[number];

export const MEMBER_OUTCOMES = ['included', 'excluded', 'failed'] as const;
export type MemberOutcome = (typeof MEMBER_OUTCOMES)[number];

/** The pack's review as stored when the Collective Absence was sent: its issues and the dataset versions it read. */
export interface StoredCollectiveReview {
  readonly issues: readonly CollectiveIssue[];
  readonly pins: readonly DatasetPin[];
  readonly pack: string;
  readonly release: string;
  readonly recordsOnly?: true;
}

const column = (name: string) => sql.identifier(name);

export const timeOffCollectiveAbsence = tenantTable('time_off_collective_absence', {
  legalEntityId: idColumn('legal_entity_id').notNull(),
  scopeKind: enumColumn('scope_kind', COLLECTIVE_SCOPES).notNull(),
  /** The Establishments or units of the scope (units with those below them); empty for the whole Legal Entity. */
  scopeIds: jsonb('scope_ids').$type<readonly Id[]>().notNull().default([]),
  /** The name the Organization gave it ("Parada coletiva da Fábrica Manaus"). */
  name: text('name').notNull(),
  typeCode: text('type_code').notNull(),
  state: enumColumn('state', COLLECTIVE_STATES).notNull(),
  note: text('note'),
  review: jsonb('review').$type<StoredCollectiveReview | null>(),
  revision: integer('revision').notNull().default(0),
  approvalCaseId: idColumn('approval_case_id'),
  /** The Host User who prepared it. */
  preparedBy: classified(text('prepared_by').notNull(), 'directory'),
  appliedAt: instantColumn('applied_at'),
  cancelReason: text('cancel_reason'),
  version: integer('version').notNull().default(1),
}, table => [
  index('time_off_collective_absence_entity_idx').on(table.organizationId, table.legalEntityId, table.state),
]);

export const timeOffCollectivePeriod = tenantTable('time_off_collective_period', {
  collectiveAbsenceId: idColumn('collective_absence_id').notNull(),
  sequence: integer('sequence').notNull(),
  startsOn: localDateColumn('starts_on').notNull(),
  /** Last day, inclusive. */
  endsOn: localDateColumn('ends_on').notNull(),
}, (table, { reference }) => [
  reference(table.collectiveAbsenceId, timeOffCollectiveAbsence, { onDelete: 'cascade' }),
  unique('time_off_collective_period_sequence_unique').on(table.organizationId, table.collectiveAbsenceId, table.sequence),
  check('time_off_collective_period_dates_check', sql`${column('ends_on')} >= ${column('starts_on')}`),
]);

export const timeOffCollectiveMember = tenantTable('time_off_collective_member', {
  collectiveAbsenceId: idColumn('collective_absence_id').notNull(),
  relationshipId: idColumn('relationship_id').notNull(),
  personId: idColumn('person_id').notNull(),
  legalEntityId: idColumn('legal_entity_id').notNull(),
  ...classified({
    outcome: enumColumn('outcome', MEMBER_OUTCOMES).notNull(),
    /** The pack's exclusion code, or the copy key of the refusal of a failed member. */
    reason: text('reason'),
    proportional: boolean('proportional').notNull().default(false),
    /** What the member held for it, as an exact decimal; `null` when unknown. */
    entitledDays: text('entitled_days'),
    /** Days recorded under the paid-leave type, beyond what the member held. */
    paidLeaveDays: integer('paid_leave_days').notNull().default(0),
    warnings: jsonb('warnings').$type<readonly string[]>().notNull().default([]),
    absenceIds: jsonb('absence_ids').$type<readonly Id[]>().notNull().default([]),
  }, 'time'),
  appliedAt: instantColumn('applied_at').notNull(),
}, (table, { reference }) => [
  reference(table.collectiveAbsenceId, timeOffCollectiveAbsence),
  unique('time_off_collective_member_relationship_unique').on(table.organizationId, table.collectiveAbsenceId, table.relationshipId),
  index('time_off_collective_member_relationship_idx').on(table.organizationId, table.relationshipId),
]);

export type CollectiveRow = typeof timeOffCollectiveAbsence.$inferSelect;
export type CollectivePeriodRow = typeof timeOffCollectivePeriod.$inferSelect;
export type CollectiveMemberRow = typeof timeOffCollectiveMember.$inferSelect;

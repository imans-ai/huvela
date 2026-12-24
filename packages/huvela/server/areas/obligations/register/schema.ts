/**
 * Tables of operation group `register` of the `obligations` area, in the `huvela` schema (ADR 0013),
 * prefixed `obligations_`. Re-exported by the area's `schema.ts`.
 *
 * - `obligations_obligation`: one Obligation (ADR 0053): its definition (a pack code or an
 *   Organization definition's code), the producer and the fact that opened it with the occurrence
 *   key (unique while not cancelled, so opening is idempotent), the Legal Entity and, when it is
 *   about a person, the Person and relationship (for the access module), the fact date or the
 *   period, the due date with its explanation and the dataset versions used, the deliverer, the
 *   evidence it needs, its stored state, lateness stored at delivery and the reason of a
 *   cancellation, waiver or "not applicable". The fact date and the producer's parameters reveal an
 *   employment fact (an admission, a termination): Data Class `employment`.
 * - `obligations_attempt` (immutable): one delivery with its evidence level, the Document or the
 *   receipt reference, who recorded it and on whose behalf.
 * - `obligations_calendar`: the day a Legal Entity's register starts. Facts dated before it (the
 *   history an Organization brings with it) open nothing; recurring obligations are opened from its
 *   month on.
 */
import { sql } from 'drizzle-orm';
import { boolean, index, integer, jsonb, text, uniqueIndex } from 'drizzle-orm/pg-core';
import { classified, enumColumn, idColumn, instantColumn, localDateColumn, tenantTable } from '../../../db/schema/columns';
import type { DatasetPin } from '../../../kernel/country';
import type { LocalDate } from '../../../kernel/time';
import { COMPLETION_EVIDENCE, DELIVERERS, EVIDENCE_LEVELS, OBLIGATION_STATES } from './domain/obligation';

/** Why the due date is what it is: the calendar kernel's explanation, kept as the Obligation opened. */
export interface DueExplanation {
  /** The day the rule counted from. */
  readonly anchor: LocalDate | null;
  /** Where the rule landed before a day was passed over. */
  readonly start: LocalDate | null;
  readonly skipped: readonly { readonly date: LocalDate; readonly reason: string }[];
  readonly legalReference: string | null;
  readonly researchReference: string | null;
  readonly unconfirmed: string | null;
  /** The calendar could not answer (a dataset beyond coverage): the due date is the nominal one. */
  readonly stale: boolean;
}

export const obligationsObligation = tenantTable('obligations_obligation', {
  definitionCode: text('definition_code').notNull(),
  definitionSource: enumColumn('definition_source', ['pack', 'organization'] as const).notNull(),
  kind: enumColumn('kind', ['duty', 'filing'] as const).notNull(),
  /** The Agenda Family. */
  family: text('family').notNull(),
  counterparty: text('counterparty').notNull(),
  /** The event a filing declares (`S-2200`) and its Filing Family; `null` for a duty. */
  eventType: text('event_type'),
  filingFamily: text('filing_family'),
  /** The producer that opened it (`people.relationships`, `obligations.periods`). */
  producer: text('producer').notNull(),
  /** The fact it answers: `<event>:<reference>` (`admission:<relationship>`) or `period:<Legal Entity>:<period>`. */
  factReference: text('fact_reference').notNull(),
  /** `<definition code>:<fact reference>`, never a date. */
  occurrenceKey: text('occurrence_key').notNull(),
  legalEntityId: idColumn('legal_entity_id').notNull(),
  /** The subject the producer reported: a relationship, a run, a Legal Entity's period. */
  subjectKind: text('subject_kind').notNull(),
  subjectId: idColumn('subject_id').notNull(),
  personId: idColumn('person_id'),
  relationshipId: idColumn('relationship_id'),
  factDate: classified(localDateColumn('fact_date'), 'employment'),
  /** The period of a recurring obligation (`2026-10`, `2025`). */
  periodReference: text('period_reference'),
  /** The producer's parameters for the copy (references and codes only). */
  params: classified(jsonb('params').$type<Readonly<Record<string, string | number>>>().notNull().default({}), 'employment'),
  dueOn: localDateColumn('due_on').notNull(),
  dueExplanation: jsonb('due_explanation').$type<DueExplanation>().notNull(),
  /** The calendar's dataset versions and the definitions' dataset the due date used. */
  dueVersions: jsonb('due_versions').$type<readonly DatasetPin[]>().notNull().default([]),
  dueOrganizationDays: jsonb('due_organization_days').$type<readonly string[]>().notNull().default([]),
  leadDays: integer('lead_days').notNull(),
  completion: enumColumn('completion', COMPLETION_EVIDENCE).notNull(),
  waivable: boolean('waivable').notNull().default(false),
  deliverer: enumColumn('deliverer', DELIVERERS).notNull(),
  state: enumColumn('state', OBLIGATION_STATES).notNull().default('open'),
  deliveredOn: localDateColumn('delivered_on'),
  deliveredLate: boolean('delivered_late'),
  daysLate: integer('days_late'),
  /** Why it was cancelled, waived, found not to apply or left for a decision. */
  closedReason: text('closed_reason'),
  /** A producer no longer expects it but it was delivered: a person decides. */
  decisionNeeded: boolean('decision_needed').notNull().default(false),
  closedAt: instantColumn('closed_at'),
  version: integer('version').notNull().default(1),
  updatedAt: instantColumn('updated_at'),
}, table => [
  uniqueIndex('obligations_obligation_live_key_unique').on(table.organizationId, table.occurrenceKey).where(sql`"state" <> 'cancelled'`),
  index('obligations_obligation_due_idx').on(table.organizationId, table.legalEntityId, table.dueOn),
  index('obligations_obligation_fact_idx').on(table.organizationId, table.producer, table.factReference),
  index('obligations_obligation_person_idx').on(table.organizationId, table.personId),
]);

export const obligationsAttempt = tenantTable('obligations_attempt', {
  obligationId: idColumn('obligation_id').notNull(),
  level: enumColumn('level', EVIDENCE_LEVELS).notNull(),
  /** The Document proves a payment (an Obligation whose completion is `payment`). */
  paymentProof: boolean('payment_proof').notNull().default(false),
  deliveredOn: localDateColumn('delivered_on').notNull(),
  documentId: idColumn('document_id'),
  receipt: text('receipt'),
  note: text('note'),
  recordedBy: classified(text('recorded_by').notNull(), 'directory'),
  /** The processor the analyst recorded it for, when the processor delivered. */
  onBehalfOf: text('on_behalf_of'),
  recordedAt: instantColumn('recorded_at').notNull(),
}, (table, { reference }) => [
  reference(table.obligationId, obligationsObligation),
  index('obligations_attempt_obligation_idx').on(table.organizationId, table.obligationId),
]);

export const obligationsCalendar = tenantTable('obligations_calendar', {
  legalEntityId: idColumn('legal_entity_id').notNull(),
  /** The first day whose facts and periods the register opens obligations for. */
  startedOn: localDateColumn('started_on').notNull(),
  version: integer('version').notNull().default(1),
}, table => [
  uniqueIndex('obligations_calendar_entity_unique').on(table.organizationId, table.legalEntityId),
]);

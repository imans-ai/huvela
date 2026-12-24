/**
 * Tables of operation group `authorisations` of the `pay` area, in the `huvela` schema (ADR 0013),
 * prefixed `pay_`. Re-exported by the area's `schema.ts`.
 *
 * - `pay_authorisation`: a Deduction Authorisation: the recorded legal basis of a deduction from
 *   one relationship's pay, with its evidence (a Document, or the Clause Version of a collective
 *   clause), validity, limit, the Run Kinds it covers and its state. The basis, state and limit are
 *   `payroll_financial` (the run simply has no line once it is opposed); the reference of a court
 *   order or a consigned credit and the reason of an advance are `payroll_restricted`.
 * - `pay_payee`: the third party a court order or a consigned credit pays (name, identifier,
 *   payment account), `payroll_restricted`, one per authorisation. The worker reads their own lines
 *   but never the Payee's account.
 * - `pay_opposition`: an Opposition Record of a relationship to a collective clause's contribution,
 *   received on a day through a channel, with evidence; immutable, withdrawn by a second row. Its
 *   content is `protected`.
 *
 * The relationship, the Person, the Legal Entity, the Document, the agreement and its Clause Version
 * are other modules' records, checked through their entry points: no foreign key.
 */
import { index, integer, jsonb, text, unique } from 'drizzle-orm/pg-core';
import { classified, enumColumn, idColumn, instantColumn, localDateColumn, tenantTable } from '../../../db/schema/columns';
import { BASES, LIMIT_KINDS, OPPOSITION_CHANNELS, STORED_STATES } from './domain/basis';

export const payAuthorisation = tenantTable('pay_authorisation', {
  relationshipId: idColumn('relationship_id').notNull(),
  personId: idColumn('person_id').notNull(),
  legalEntityId: idColumn('legal_entity_id').notNull(),
  ...classified({
    basis: enumColumn('basis', BASES).notNull(),
    state: enumColumn('state', STORED_STATES).notNull(),
    limitKind: enumColumn('limit_kind', LIMIT_KINDS).notNull(),
    limitAmount: text('limit_amount'),
    limitRate: text('limit_rate'),
  }, 'payroll_financial'),
  ...classified({
    reference: text('reference'),
    note: text('note'),
    endReason: text('end_reason'),
  }, 'payroll_restricted'),
  validFrom: localDateColumn('valid_from').notNull(),
  /** The first day it no longer covers; `null` while open-ended. */
  validUntil: localDateColumn('valid_until'),
  /** The first day a revocation or an opposition stopped it. */
  endedOn: localDateColumn('ended_on'),
  evidenceDocumentId: idColumn('evidence_document_id'),
  agreementId: idColumn('agreement_id'),
  clauseVersionId: idColumn('clause_version_id'),
  /** The Run Kinds it covers; empty: every kind. */
  runKinds: jsonb('run_kinds').$type<readonly string[]>().notNull().default([]),
  recordedBy: text('recorded_by').notNull(),
  version: integer('version').notNull().default(1),
  updatedAt: instantColumn('updated_at'),
}, table => [
  index('pay_authorisation_relationship_idx').on(table.organizationId, table.relationshipId),
  index('pay_authorisation_clause_idx').on(table.organizationId, table.clauseVersionId),
]);

export const payPayee = tenantTable('pay_payee', {
  authorisationId: idColumn('authorisation_id').notNull(),
  relationshipId: idColumn('relationship_id').notNull(),
  personId: idColumn('person_id').notNull(),
  legalEntityId: idColumn('legal_entity_id').notNull(),
  ...classified({
    name: text('name').notNull(),
    identifier: text('identifier'),
    scheme: text('scheme'),
    details: jsonb('details').$type<Readonly<Record<string, string>>>().notNull().default({}),
    masked: text('masked'),
  }, 'payroll_restricted'),
  version: integer('version').notNull().default(1),
  updatedAt: instantColumn('updated_at'),
}, (table, { reference }) => [
  reference(table.authorisationId, payAuthorisation),
  unique('pay_payee_authorisation_unique').on(table.organizationId, table.authorisationId),
]);

export const OPPOSITION_KINDS = ['opposition', 'withdrawal'] as const;

export const payOpposition = tenantTable('pay_opposition', {
  relationshipId: idColumn('relationship_id').notNull(),
  personId: idColumn('person_id').notNull(),
  legalEntityId: idColumn('legal_entity_id').notNull(),
  agreementId: idColumn('agreement_id').notNull(),
  clauseVersionId: idColumn('clause_version_id').notNull(),
  ...classified({
    kind: enumColumn('kind', OPPOSITION_KINDS).notNull(),
    receivedOn: localDateColumn('received_on').notNull(),
    channel: enumColumn('channel', OPPOSITION_CHANNELS).notNull(),
    note: text('note'),
    evidenceDocumentId: idColumn('evidence_document_id'),
  }, 'protected'),
  /** A withdrawal names the opposition it withdraws. */
  withdrawsId: idColumn('withdraws_id'),
  recordedBy: text('recorded_by').notNull(),
}, table => [
  index('pay_opposition_relationship_idx').on(table.organizationId, table.relationshipId, table.clauseVersionId),
]);

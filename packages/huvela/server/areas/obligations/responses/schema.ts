/**
 * Tables of operation group `responses` of the `obligations` area, in the `huvela` schema (ADR
 * 0013), prefixed `obligations_`. Re-exported by the area's `schema.ts`.
 *
 * - `obligations_response` (immutable): an Authority Response or a counterparty's return, recorded
 *   by hand with its evidence Document: about an attempt of an Obligation or a Filing Revision;
 *   outcome, receipt, the authority's messages, who recorded it and from what.
 * - `obligations_rejection_decision` (immutable): the disposition a person gave a rejection, and,
 *   when the processor's correction changed what Huvela believes, whether the difference stays open.
 * - `obligations_external_filing` (immutable): an External Filing Record, an event filed outside
 *   Huvela whose receipt is known, so that a requirement waiting on its predecessor can go on.
 */
import { boolean, index, jsonb, text } from 'drizzle-orm/pg-core';
import { classified, enumColumn, idColumn, instantColumn, localDateColumn, tenantTable } from '../../../db/schema/columns';
import { REJECTION_DISPOSITIONS } from '../filings/domain/filing';
import { obligationsFilingRevision } from '../filings/schema';
import { obligationsAttempt, obligationsObligation } from '../register/schema';
import { RESPONSE_OUTCOMES } from './domain/responses';

/** One message of an authority, as the filer copied it. */
export type AuthorityMessage = { readonly code: string | null; readonly text: string };

export const obligationsResponse = tenantTable('obligations_response', {
  obligationId: idColumn('obligation_id').notNull(),
  attemptId: idColumn('attempt_id'),
  revisionId: idColumn('revision_id'),
  outcome: enumColumn('outcome', RESPONSE_OUTCOMES).notNull(),
  receipt: text('receipt'),
  /** The authority's messages may repeat personal data the filing carried. */
  messages: classified(jsonb('messages').$type<readonly AuthorityMessage[]>().notNull().default([]), 'employment'),
  respondedOn: localDateColumn('responded_on').notNull(),
  documentId: idColumn('document_id'),
  recordedBy: classified(text('recorded_by').notNull(), 'directory'),
  onBehalfOf: text('on_behalf_of'),
  recordedAt: instantColumn('recorded_at').notNull(),
}, (table, { reference }) => [
  reference(table.obligationId, obligationsObligation),
  reference(table.attemptId, obligationsAttempt),
  reference(table.revisionId, obligationsFilingRevision),
  index('obligations_response_obligation_idx').on(table.organizationId, table.obligationId),
]);

export const obligationsRejectionDecision = tenantTable('obligations_rejection_decision', {
  responseId: idColumn('response_id').notNull(),
  disposition: enumColumn('disposition', REJECTION_DISPOSITIONS).notNull(),
  /** The processor's correction left Huvela's facts different: open until aligned or accepted. */
  divergenceOpen: boolean('divergence_open').notNull().default(false),
  reason: text('reason').notNull(),
  decidedBy: classified(text('decided_by').notNull(), 'directory'),
  decidedAt: instantColumn('decided_at').notNull(),
}, (table, { reference }) => [
  reference(table.responseId, obligationsResponse),
]);

export const obligationsExternalFiling = tenantTable('obligations_external_filing', {
  legalEntityId: idColumn('legal_entity_id').notNull(),
  eventType: text('event_type').notNull(),
  personId: idColumn('person_id'),
  relationshipId: idColumn('relationship_id'),
  factDate: classified(localDateColumn('fact_date'), 'employment'),
  receipt: text('receipt').notNull(),
  environment: enumColumn('environment', ['production', 'restricted'] as const).notNull().default('production'),
  documentId: idColumn('document_id'),
  source: enumColumn('source', ['hand', 'import'] as const).notNull(),
  importRunId: idColumn('import_run_id'),
  recordedBy: classified(text('recorded_by').notNull(), 'directory'),
  recordedAt: instantColumn('recorded_at').notNull(),
}, table => [
  index('obligations_external_filing_subject_idx').on(table.organizationId, table.relationshipId, table.eventType),
]);

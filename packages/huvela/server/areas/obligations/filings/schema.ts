/**
 * Tables of operation group `filings` of the `obligations` area, in the `huvela` schema (ADR 0013),
 * prefixed `obligations_`. Re-exported by the area's `schema.ts`.
 *
 * - `obligations_filing_requirement`: the filing side of an Obligation of kind `filing`: event type
 *   and family, fact date, the filer as the "who files" setting said when it opened, the three
 *   status axes, why it is blocked, the marks that end it outside them, and the requirement it
 *   supersedes or is superseded by.
 * - `obligations_filing_revision` (immutable): a revision of what is declared: a Fact Notice in the
 *   first release, with its action, the receipt it cites, the validation, the pins (layout, pack
 *   release, readings), the payload hash and an event identifier reused on retries. The payload
 *   holds personal and contract data: Data Classes `employment`, `personal_identity` and
 *   `compensation`.
 * - `obligations_filing_package`: revisions approved together to leave Huvela (`huvela.filings.approve`).
 * - `obligations_filing_dispatch` (immutable): a hand-off, export or (later) transmission of a package.
 */
import { index, integer, jsonb, text, unique } from 'drizzle-orm/pg-core';
import { classified, enumColumn, idColumn, instantColumn, localDateColumn, tenantTable } from '../../../db/schema/columns';
import type { DatasetPin } from '../../../kernel/country';
import { FILERS } from '../definitions/domain/definitions';
import { obligationsObligation } from '../register/schema';
import {
  AUTHORITY_STATES, BLOCKED_REASONS, DISPATCH_CHANNELS, DISPATCH_STATES, type FactNotice, PREPARATION_STATES, REQUIREMENT_MARKS, REVISION_ACTIONS,
  REVISION_CONTENTS,
} from './domain/filing';

/** What a revision pinned when it was built. */
export interface RevisionPins {
  readonly layout: string | null;
  readonly layoutPin: DatasetPin | null;
  readonly packRelease: string | null;
  readonly filer: string;
  /** The fact groups read and the row of each, for a later lock of kind `filing`. */
  readonly readings: Readonly<Record<string, string | null>>;
}

export const obligationsFilingRequirement = tenantTable('obligations_filing_requirement', {
  obligationId: idColumn('obligation_id').notNull(),
  eventType: text('event_type').notNull(),
  eventFamily: text('event_family').notNull(),
  factDate: classified(localDateColumn('fact_date').notNull(), 'employment'),
  filer: enumColumn('filer', FILERS).notNull(),
  externalPartyId: idColumn('external_party_id'),
  preparation: enumColumn('preparation', PREPARATION_STATES).notNull().default('draft'),
  dispatch: enumColumn('dispatch', DISPATCH_STATES).notNull().default('pending'),
  authority: enumColumn('authority', AUTHORITY_STATES).notNull().default('unknown'),
  blockedReason: enumColumn('blocked_reason', BLOCKED_REASONS),
  mark: enumColumn('mark', REQUIREMENT_MARKS),
  /** The receipt of the accepted event, once one is recorded. */
  receipt: text('receipt'),
  supersedes: idColumn('supersedes'),
  supersededBy: idColumn('superseded_by'),
  version: integer('version').notNull().default(1),
  updatedAt: instantColumn('updated_at'),
}, (table, { reference }) => [
  reference(table.obligationId, obligationsObligation),
  unique('obligations_filing_requirement_obligation_unique').on(table.organizationId, table.obligationId),
  index('obligations_filing_requirement_event_idx').on(table.organizationId, table.eventType),
]);

export const obligationsFilingRevision = tenantTable('obligations_filing_revision', {
  requirementId: idColumn('requirement_id').notNull(),
  /** 1, 2, … within the requirement. */
  number: integer('number').notNull(),
  content: enumColumn('content', REVISION_CONTENTS).notNull(),
  action: enumColumn('action', REVISION_ACTIONS).notNull(),
  payload: classified(jsonb('payload').$type<FactNotice>().notNull(), 'employment', 'personal_identity', 'compensation', 'health_clinical'),
  /** The receipt of the event this revision rectifies or excludes. */
  citesReceipt: text('cites_receipt'),
  /** The missing fields and notes at build time. */
  validation: jsonb('validation').$type<{ readonly missing: readonly string[]; readonly notes: readonly string[] }>().notNull(),
  pins: jsonb('pins').$type<RevisionPins>().notNull(),
  payloadHash: text('payload_hash').notNull(),
  /** Reused on retries of the same revision, so a filer never declares it twice. */
  eventIdentifier: text('event_identifier').notNull(),
  builtBy: classified(text('built_by').notNull(), 'directory'),
  builtAt: instantColumn('built_at').notNull(),
}, (table, { reference }) => [
  reference(table.requirementId, obligationsFilingRequirement),
  unique('obligations_filing_revision_number_unique').on(table.organizationId, table.requirementId, table.number),
]);

export const obligationsFilingPackage = tenantTable('obligations_filing_package', {
  legalEntityId: idColumn('legal_entity_id').notNull(),
  revisionIds: jsonb('revision_ids').$type<readonly string[]>().notNull(),
  approvedBy: classified(text('approved_by').notNull(), 'directory'),
  approvedAt: instantColumn('approved_at').notNull(),
  note: text('note'),
}, table => [
  index('obligations_filing_package_entity_idx').on(table.organizationId, table.legalEntityId),
]);

export const obligationsFilingDispatch = tenantTable('obligations_filing_dispatch', {
  packageId: idColumn('package_id').notNull(),
  channel: enumColumn('channel', DISPATCH_CHANNELS).notNull(),
  recipient: text('recipient'),
  dispatchedOn: localDateColumn('dispatched_on').notNull(),
  documentId: idColumn('document_id'),
  note: text('note'),
  recordedBy: classified(text('recorded_by').notNull(), 'directory'),
  onBehalfOf: text('on_behalf_of'),
  recordedAt: instantColumn('recorded_at').notNull(),
}, (table, { reference }) => [
  reference(table.packageId, obligationsFilingPackage),
]);

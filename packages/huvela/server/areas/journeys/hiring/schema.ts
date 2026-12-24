/**
 * Tables of operation group `hiring` of the `journeys` area, in the `huvela` schema (ADR 0013),
 * prefixed `journeys_`. Re-exported by the area's `schema.ts`.
 *
 * - `journeys_hiring_case`: one Hiring Case (class `employment`): the Person, the draft
 *   relationship once there is one (a case opened from the new-person page is `drafting` until HR
 *   drafts it), the source and its reference (an offer, idempotent), the state and its moments, the
 *   start first proposed, the hiring manager recruiting named, the two Journeys it opened, and the
 *   cancellation.
 * - `journeys_collection_section`: the state of one Collection Section of a case: who sent it (the
 *   hire, or HR in assisted entry), its revision, the review and the return reason (class
 *   `employment`), and the values sent while they wait for review (class `personal_identity`). The
 *   data stays with its owner: once accepted, the values are applied through the owner's command
 *   and cleared here.
 * - `journeys_kit_document`: one document of the Hiring Document Kit (class `employment`): the kit
 *   item, the Document and the version to sign, its state and how it was signed. The Document, its
 *   signers and the Acceptances are the `documents` kernel's.
 *
 * Every row carries the subject's Person, relationship and Legal Entity, written at the command,
 * so that the access module decides HR's reads in plain SQL. The relationship, the Person, the
 * Journeys and the Documents are referenced by id only.
 */
import { index, integer, jsonb, text, unique } from 'drizzle-orm/pg-core';
import { classified, enumColumn, idColumn, instantColumn, localDateColumn, tenantTable } from '../../../db/schema/columns';
import type { RelationshipKind } from '../../../kernel/people-port';
import { CASE_SOURCES, CASE_STATES, ENTRY_KINDS, KIT_STATES, SECTION_STATES, SIGNING_METHODS } from './domain/model';

export const journeysHiringCase = tenantTable('journeys_hiring_case', {
  personId: idColumn('person_id').notNull(),
  relationshipId: idColumn('relationship_id'),
  legalEntityId: idColumn('legal_entity_id'),
  ...classified({
    kind: text('kind').$type<RelationshipKind>(),
    source: enumColumn('source', CASE_SOURCES).notNull(),
    sourceRef: text('source_ref'),
    sourceRevision: integer('source_revision'),
    state: enumColumn('state', CASE_STATES).notNull(),
    /** The first day as first proposed, kept when the start moves. */
    originalStart: localDateColumn('original_start'),
    hiringManagerPersonId: idColumn('hiring_manager_person_id'),
    /** Documents the candidate supplied to recruiting, which changed purpose to the personnel record. */
    suppliedDocumentIds: jsonb('supplied_document_ids').$type<readonly string[]>().notNull().default([]),
    hiringJourneyId: idColumn('hiring_journey_id'),
    onboardingJourneyId: idColumn('onboarding_journey_id'),
    openedBy: text('opened_by'),
    readyAt: instantColumn('ready_at'),
    formalizedAt: instantColumn('formalized_at'),
    /** When the manager may see the incoming report: at formalization. */
    releasedAt: instantColumn('released_at'),
    cancelledAt: instantColumn('cancelled_at'),
    cancelledBy: text('cancelled_by'),
    cancelReason: text('cancel_reason'),
  }, 'employment'),
  version: integer('version').notNull().default(1),
}, table => [
  unique('journeys_hiring_case_source_unique').on(table.organizationId, table.source, table.sourceRef),
  unique('journeys_hiring_case_relationship_unique').on(table.organizationId, table.relationshipId),
  index('journeys_hiring_case_person_idx').on(table.organizationId, table.personId),
  index('journeys_hiring_case_state_idx').on(table.organizationId, table.state),
]);

export const journeysCollectionSection = tenantTable('journeys_collection_section', {
  caseId: idColumn('case_id').notNull(),
  personId: idColumn('person_id').notNull(),
  relationshipId: idColumn('relationship_id'),
  legalEntityId: idColumn('legal_entity_id'),
  sectionKey: text('section_key').notNull(),
  ...classified({
    state: enumColumn('state', SECTION_STATES).notNull(),
    revision: integer('revision').notNull().default(0),
    enteredBy: enumColumn('entered_by', ENTRY_KINDS),
    submittedAt: instantColumn('submitted_at'),
    submittedBy: text('submitted_by'),
    reviewedAt: instantColumn('reviewed_at'),
    reviewedBy: text('reviewed_by'),
    returnReason: text('return_reason'),
  }, 'employment'),
  ...classified({
    draft: jsonb('draft').$type<Readonly<Record<string, string | null>>>(),
  }, 'personal_identity'),
  version: integer('version').notNull().default(1),
}, (table, { reference }) => [
  reference(table.caseId, journeysHiringCase),
  unique('journeys_collection_section_unique').on(table.organizationId, table.caseId, table.sectionKey),
]);

export const journeysKitDocument = tenantTable('journeys_kit_document', {
  caseId: idColumn('case_id').notNull(),
  personId: idColumn('person_id').notNull(),
  relationshipId: idColumn('relationship_id').notNull(),
  legalEntityId: idColumn('legal_entity_id').notNull(),
  itemKey: text('item_key').notNull(),
  ...classified({
    documentType: text('document_type').notNull(),
    state: enumColumn('state', KIT_STATES).notNull().default('pending'),
    /** The generated Document, or the signed copy stored when no template exists. */
    documentId: idColumn('document_id'),
    versionId: idColumn('version_id'),
    method: enumColumn('method', SIGNING_METHODS),
    signedOn: localDateColumn('signed_on'),
    completedAt: instantColumn('completed_at'),
    supersededAt: instantColumn('superseded_at'),
  }, 'employment'),
  version: integer('version').notNull().default(1),
}, (table, { reference }) => [
  reference(table.caseId, journeysHiringCase),
  index('journeys_kit_document_case_idx').on(table.organizationId, table.caseId),
]);

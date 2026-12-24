/**
 * Tables of operation group `work-access` of the `assets` area, in the `huvela` schema (ADR 0013),
 * prefixed `assets_`. Re-exported by the area's `schema.ts`.
 *
 * - `assets_work_resource`: something a person is given access to: an e-mail, an application, a
 *   VPN, a drive, a door group, a card; its kind (a Catalog item), ordered levels, who approves,
 *   the resource owner, the review interval, the provisioner (default `manual`) and the named
 *   Custodian when not the profile holders.
 * - `assets_work_access`: one relationship's access to one resource at a level (ADR 0084, ADR 0085):
 *   requested, approved, activated, removal requested for an instant, confirmed or failed, each with
 *   who and when. The account identifier is the only thing kept about the account: never a
 *   password, a token, a recovery code or a card number.
 * - `assets_access_review`: an Access Review of one Work Access, due at the resource's interval;
 *   silence never removes access.
 */
import { boolean, index, integer, jsonb, text } from 'drizzle-orm/pg-core';
import { classified, enumColumn, idColumn, instantColumn, localDateColumn, tenantTable } from '../../../db/schema/columns';
import type { Id } from '../../../kernel/ids';
import { APPROVALS, OWNER_APPROVALS, REVIEW_STATES, type ResourceLevel, WORK_ACCESS_STATES } from './domain/model';

export const assetsWorkResource = tenantTable('assets_work_resource', {
  name: text('name').notNull(),
  /** A code of the `assets.work_resource_kind` Catalog. */
  kind: text('kind').notNull(),
  levels: jsonb('levels').$type<readonly ResourceLevel[]>().notNull(),
  approval: enumColumn('approval', APPROVALS).notNull(),
  ownerPersonId: idColumn('owner_person_id'),
  custodianPersonId: idColumn('custodian_person_id'),
  /** Days between Access Reviews; `null`: never reviewed. */
  reviewIntervalDays: integer('review_interval_days'),
  provisionerKey: text('provisioner_key').notNull().default('manual'),
  /** The Legal Entities whose relationships may hold it; empty: all. */
  legalEntityIds: jsonb('legal_entity_ids').$type<readonly Id[]>().notNull().default([]),
  active: boolean('active').notNull().default(true),
  version: integer('version').notNull().default(1),
});

export const assetsWorkAccess = tenantTable('assets_work_access', {
  relationshipId: idColumn('relationship_id').notNull(),
  personId: idColumn('person_id').notNull(),
  legalEntityId: idColumn('legal_entity_id').notNull(),
  workResourceId: idColumn('work_resource_id').notNull(),
  ...classified({
    level: text('level').notNull(),
    /** The account's identifier (a login, an address, a badge group); never a credential. */
    accountIdentifier: text('account_identifier'),
    state: enumColumn('state', WORK_ACCESS_STATES).notNull(),
    requestedAt: instantColumn('requested_at').notNull(),
    approvalCaseId: idColumn('approval_case_id'),
    managerApproved: boolean('manager_approved').notNull().default(false),
    ownerApproval: enumColumn('owner_approval', OWNER_APPROVALS).notNull(),
    approvedAt: instantColumn('approved_at'),
    activatedAt: instantColumn('activated_at'),
    /** The instant the removal is requested for (a last day's end, a Communication). */
    removeAt: instantColumn('remove_at'),
    removalReason: text('removal_reason'),
    removalConfirmedAt: instantColumn('removal_confirmed_at'),
    removalFailedAt: instantColumn('removal_failed_at'),
    failureNote: text('failure_note'),
    evidenceDocumentIds: jsonb('evidence_document_ids').$type<readonly Id[]>().notNull().default([]),
    journeyRef: text('journey_ref'),
    nextReviewOn: localDateColumn('next_review_on'),
  }, 'employment'),
  requestedBy: text('requested_by').notNull(),
  activatedBy: text('activated_by'),
  removalRequestedBy: text('removal_requested_by'),
  removalConfirmedBy: text('removal_confirmed_by'),
  claimedBy: text('claimed_by'),
  version: integer('version').notNull().default(1),
}, (table, { reference }) => [
  reference(table.workResourceId, assetsWorkResource),
  index('assets_work_access_relationship_idx').on(table.organizationId, table.relationshipId, table.state),
  index('assets_work_access_state_idx').on(table.organizationId, table.state),
]);

export const assetsAccessReview = tenantTable('assets_access_review', {
  workAccessId: idColumn('work_access_id').notNull(),
  relationshipId: idColumn('relationship_id').notNull(),
  personId: idColumn('person_id').notNull(),
  legalEntityId: idColumn('legal_entity_id').notNull(),
  ...classified({
    dueOn: localDateColumn('due_on').notNull(),
    state: enumColumn('state', REVIEW_STATES).notNull(),
    escalatedAt: instantColumn('escalated_at'),
    answeredAt: instantColumn('answered_at'),
    note: text('note'),
  }, 'employment'),
  answeredBy: text('answered_by'),
  version: integer('version').notNull().default(1),
}, (table, { reference }) => [
  reference(table.workAccessId, assetsWorkAccess),
  index('assets_access_review_state_idx').on(table.organizationId, table.state, table.dueOn),
]);

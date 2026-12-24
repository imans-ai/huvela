/**
 * Tables of operation group `equipment` of the `safety` area, in the `huvela` schema (ADR 0013),
 * prefixed `safety_`. Re-exported by the area's `schema.ts`.
 */
import { boolean, integer, jsonb, text, unique } from 'drizzle-orm/pg-core';
import { classified, idColumn, localDateColumn, tenantTable } from '../../../db/schema/columns';
import type { ItemDetails, IssueReason } from './model';

const anchors = () => ({
  relationshipId: classified(idColumn('relationship_id').notNull(), 'employment'),
  personId: classified(idColumn('person_id').notNull(), 'employment'),
  legalEntityId: idColumn('legal_entity_id').notNull(),
});

export const safetyPpeItem = tenantTable('safety_ppe_item', {
  legalEntityId: idColumn('legal_entity_id').notNull(),
  type: text('type').notNull(),
  details: jsonb('details').$type<ItemDetails>().notNull(),
  version: integer('version').notNull(),
});

export const safetyPpeIssue = tenantTable('safety_ppe_issue', {
  ...anchors(),
  itemId: classified(idColumn('item_id').notNull(), 'employment'),
  type: classified(text('type').notNull(), 'employment'),
  snapshot: classified(jsonb('snapshot').$type<ItemDetails>().notNull(), 'employment'),
  quantity: classified(integer('quantity').notNull(), 'employment'),
  size: classified(text('size'), 'employment'),
  issuedOn: classified(localDateColumn('issued_on').notNull(), 'employment'),
  reason: classified(text('reason').$type<IssueReason>().notNull(), 'employment'),
  guidance: classified(text('guidance').notNull(), 'employment'),
  issuedBy: classified(text('issued_by').notNull(), 'employment'),
  certificateCheck: classified(text('certificate_check').notNull(), 'employment'),
  exceptionReason: classified(text('exception_reason'), 'employment'),
  requestId: classified(idColumn('request_id').notNull(), 'employment'),
  supersedes: classified(idColumn('supersedes'), 'employment'),
}, (t, { reference }) => [reference(t.itemId, safetyPpeItem), unique('safety_ppe_issue_supersedes_unique').on(t.organizationId, t.supersedes)]);

export const safetyPpeReturn = tenantTable('safety_ppe_return', {
  issueId: idColumn('issue_id').notNull(),
  returnedOn: classified(localDateColumn('returned_on').notNull(), 'employment'),
  condition: classified(text('condition').notNull(), 'employment'),
  receivedBy: classified(text('received_by').notNull(), 'employment'),
}, (t, { reference }) => [reference(t.issueId, safetyPpeIssue), unique('safety_ppe_return_issue_unique').on(t.organizationId, t.issueId)]);

export const safetyPpeChargeReferral = tenantTable('safety_ppe_charge_referral', {
  issueId: idColumn('issue_id').notNull(),
  reason: classified(text('reason').$type<'loss' | 'damage'>().notNull(), 'employment'),
  account: classified(text('account').notNull(), 'employment'),
  evidenceId: classified(idColumn('evidence_id'), 'employment'),
  referredBy: classified(text('referred_by').notNull(), 'employment'),
}, (t, { reference }) => [reference(t.issueId, safetyPpeIssue), unique('safety_ppe_charge_referral_issue_unique').on(t.organizationId, t.issueId)]);

export const safetyPpeSizeProfile = tenantTable('safety_ppe_size_profile', {
  ...anchors(),
  sizes: classified(jsonb('sizes').$type<Record<string, string>>().notNull(), 'employment'),
}, t => [unique('safety_ppe_size_profile_relationship_unique').on(t.organizationId, t.relationshipId)]);

export const safetyInstructionReceipt = tenantTable('safety_instruction_receipt', {
  ...anchors(),
  instructionId: idColumn('instruction_id').notNull(),
  requestId: classified(idColumn('request_id').notNull(), 'employment'),
}, t => [unique('safety_instruction_receipt_worker_unique').on(t.organizationId, t.instructionId, t.relationshipId)]);

export const safetyPpeDispute = tenantTable('safety_ppe_dispute', {
  issueId: idColumn('issue_id').notNull(),
  account: classified(text('account').notNull(), 'employment'),
  open: boolean('open').notNull(),
}, (t, { reference }) => [reference(t.issueId, safetyPpeIssue), unique('safety_ppe_dispute_issue_unique').on(t.organizationId, t.issueId)]);

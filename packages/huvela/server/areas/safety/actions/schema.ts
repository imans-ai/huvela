/**
 * Tables of operation group `actions` of the `safety` area, in the `huvela` schema (ADR 0013),
 * prefixed `safety_`. Re-exported by the area's `schema.ts`.
 */
import { boolean, integer, jsonb, text } from 'drizzle-orm/pg-core';
import { classified, idColumn, localDateColumn, tenantTable } from '../../../db/schema/columns';
import type { Id } from '../../../kernel/ids';
import type { LocalDate } from '../../../kernel/time';
import type { ControlLevel } from '../occurrences/domain';

export const originKinds = ['occurrence', 'investigation', 'inspection', 'committee_meeting', 'psychosocial_assessment', 'technical_document_plan', 'authority_notice', 'audit'] as const;
export type OriginKind = typeof originKinds[number];
export type Verification = 'effective' | 'partial' | 'ineffective';
export type ActionState = 'open' | 'done' | 'verified' | 'ineffective' | 'cancelled';

export const safetyAction = tenantTable('safety_action', {
  legalEntityId: idColumn('legal_entity_id').notNull(),
  establishmentId: idColumn('establishment_id').notNull(),
  originKind: text('origin_kind').$type<OriginKind>().notNull(),
  originRef: idColumn('origin_ref').notNull(),
  controlLevel: text('control_level').$type<ControlLevel>().notNull(),
  exposureGroupId: idColumn('exposure_group_id'),
  ownerPersonId: classified(idColumn('owner_person_id').notNull(), 'employment'),
  dueOn: localDateColumn('due_on').notNull(),
  originalDueOn: localDateColumn('original_due_on').notNull(),
  listId: idColumn('list_id').notNull(),
  taskId: idColumn('task_id').notNull(),
  evidence: classified(jsonb('evidence').$type<Id[]>().notNull(), 'employment'),
  state: text('state').$type<ActionState>().notNull(),
  verificationRequired: boolean('verification_required').notNull(),
  verificationAfterDays: integer('verification_after_days').notNull(),
  verificationDueOn: localDateColumn('verification_due_on'),
  result: text('result').$type<Verification>(),
  successorOf: idColumn('successor_of'),
  version: integer('version').notNull(),
});

export const safetyInspection = tenantTable('safety_inspection', {
  legalEntityId: idColumn('legal_entity_id').notNull(),
  establishmentId: idColumn('establishment_id').notNull(),
  environmentId: idColumn('environment_id'),
  on: localDateColumn('performed_on').notNull(),
  listId: idColumn('list_id').notNull(),
  inspectorPersonId: classified(idColumn('inspector_person_id').notNull(), 'employment'),
  results: classified(jsonb('results').$type<{ label: string; result: 'ok' | 'not_ok' | 'not_applicable'; photos: Id[]; actionId: Id | null }[]>().notNull(), 'employment'),
});

// `authorizations` owns the basic Authority Notice register; this holds its prevention follow-up.
export const safetyNoticeFollowup = tenantTable('safety_notice_followup', {
  legalEntityId: idColumn('legal_entity_id').notNull(),
  establishmentId: idColumn('establishment_id').notNull(),
  authority: text('authority').notNull(),
  kind: text('kind').$type<'notice' | 'fine' | 'embargo' | 'interdiction'>().notNull(),
  receivedOn: localDateColumn('received_on').notNull(),
  deadlines: jsonb('deadlines').$type<LocalDate[]>().notNull(),
  documents: jsonb('documents').$type<Id[]>().notNull(),
});

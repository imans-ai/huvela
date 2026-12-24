/**
 * Tables of operation group `catalogue` of the `learning` area, in the `huvela` schema (ADR 0013),
 * prefixed `learning_`. Re-exported by the area's `schema.ts`.
 */
import { integer, jsonb, text, uniqueIndex } from 'drizzle-orm/pg-core';
import { classified, idColumn, tenantTable } from '../../../db/schema/columns';
import type { Id } from '../../../kernel/ids';
import type { InstructorDetails, ItemDefinition, SessionPlan, SessionState } from './model';

export const learningItem = tenantTable('learning_item', {
  code: text('code').notNull(),
  version: integer('version').notNull().default(1),
  state: text('state').$type<'draft' | 'published' | 'retired'>().notNull(),
  draft: jsonb('draft').$type<ItemDefinition>(),
}, table => [uniqueIndex('learning_item_code_unique').on(table.organizationId, table.code)]);

export const learningItemVersion = tenantTable('learning_item_version', {
  itemId: idColumn('item_id').notNull(),
  number: integer('number').notNull(),
  definition: jsonb('definition').$type<ItemDefinition>().notNull(),
  quizCollections: jsonb('quiz_collections').$type<Record<string, Id>>(),
}, (table, { reference }) => [
  reference(table.itemId, learningItem),
  uniqueIndex('learning_item_version_number_unique').on(table.organizationId, table.itemId, table.number),
]);

export const learningInstructor = tenantTable('learning_instructor', {
  personId: classified(idColumn('person_id'), 'development'),
  details: classified(jsonb('details').$type<InstructorDetails>().notNull(), 'development'),
  version: integer('version').notNull().default(1),
});

export const learningSession = tenantTable('learning_session', {
  itemVersionId: idColumn('item_version_id').notNull(),
  legalEntityId: idColumn('legal_entity_id').notNull(),
  state: text('state').$type<SessionState>().notNull(),
  version: integer('version').notNull().default(1),
  plan: jsonb('plan').$type<SessionPlan>().notNull(),
}, (table, { reference }) => [reference(table.itemVersionId, learningItemVersion)]);

export const learningSessionMember = tenantTable('learning_session_member', {
  sessionId: idColumn('session_id').notNull(),
  instructorId: idColumn('instructor_id').notNull(),
  personId: classified(idColumn('person_id'), 'development'),
  role: text('role').$type<'instructor' | 'technical_responsible' | 'programme_owner'>().notNull(),
}, (table, { reference }) => [
  reference(table.sessionId, learningSession),
  reference(table.instructorId, learningInstructor),
  uniqueIndex('learning_session_member_unique').on(table.organizationId, table.sessionId, table.role, table.instructorId),
]);

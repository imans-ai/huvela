/**
 * Tables of operation group `conversations` of the `career` area, in the `huvela` schema (ADR
 * 0013), prefixed `career_`. Re-exported by the area's `schema.ts`.
 */
import { boolean, integer, jsonb, text, unique } from 'drizzle-orm/pg-core';
import { classified, enumColumn, idColumn, localDateColumn, tenantTable } from '../../../db/schema/columns';
import { type NextStep, type Topics, roles, states } from './model';

export const careerConversation = tenantTable('career_conversation', {
  personId: classified(idColumn('person_id').notNull(), 'development'), relationshipId: idColumn('relationship_id').notNull(), legalEntityId: idColumn('legal_entity_id').notNull(),
  counterpartId: classified(idColumn('counterpart_id').notNull(), 'development'), role: enumColumn('role', roles).notNull(),
  date: classified(localDateColumn('date').notNull(), 'development'), topics: classified(jsonb('topics').$type<Topics>().notNull(), 'development'),
  state: enumColumn('state', states).notNull(), summary: classified(text('summary'), 'development'), summaryAuthorId: idColumn('summary_author_id'),
  acknowledgedOn: classified(localDateColumn('acknowledged_on'), 'development'), comment: classified(text('comment'), 'development'),
  nextSteps: classified(jsonb('next_steps').$type<NextStep[]>().notNull(), 'development'), shareWithHR: boolean('share_with_hr').notNull().default(false),
  shareWithManager: idColumn('share_with_manager'), version: integer('version').notNull().default(1),
});

export const careerConversationNote = tenantTable('career_conversation_note', {
  conversationId: idColumn('conversation_id').notNull(), authorId: classified(idColumn('author_id').notNull(), 'development'),
  note: classified(text('note').notNull(), 'development'),
}, (t, { reference }) => [reference(t.conversationId, careerConversation, { onDelete: 'cascade' }), unique('career_conversation_note_author_unique').on(t.organizationId, t.conversationId, t.authorId)]);

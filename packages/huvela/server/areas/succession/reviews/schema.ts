import { integer, jsonb } from 'drizzle-orm/pg-core';
import { classified, enumColumn, localDateColumn, tenantTable } from '../../../db/schema/columns';
import type { Id } from '../../../kernel/ids';

export const successionReview = tenantTable('succession_review', {
  unitIds: classified(jsonb('unit_ids').$type<Id[]>().notNull(), 'talent'),
  date: localDateColumn('date').notNull(),
  participantRelationshipIds: classified(jsonb('participant_relationship_ids').$type<Id[]>().notNull(), 'talent'),
  discussedRelationshipIds: classified(jsonb('discussed_relationship_ids').$type<Id[]>().notNull(), 'talent'),
  state: enumColumn('state', ['planned', 'held', 'closed']).notNull(),
  version: integer('version').notNull().default(1),
});

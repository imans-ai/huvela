import { sql } from 'drizzle-orm';
import { integer, jsonb, text, uniqueIndex } from 'drizzle-orm/pg-core';
import { classified, enumColumn, idColumn, localDateColumn, tenantTable } from '../../../db/schema/columns';
import { levels } from '../model';
import { successionReview } from '../reviews/schema';

export const successionExitRisk = tenantTable('succession_exit_risk', {
  personId: classified(idColumn('person_id').notNull(), 'talent'),
  relationshipId: classified(idColumn('relationship_id').notNull(), 'talent'),
  level: classified(enumColumn('level', levels).notNull(), 'talent'),
  impact: classified(enumColumn('impact', levels).notNull(), 'talent'),
  reasons: classified(jsonb('reasons').$type<string[]>().notNull(), 'talent'),
  note: classified(text('note').notNull(), 'talent'),
  author: classified(text('author').notNull(), 'talent'),
  recordedOn: localDateColumn('recorded_on').notNull(),
  reviewBy: localDateColumn('review_by').notNull(),
  reviewId: idColumn('review_id'),
  supersedes: idColumn('supersedes'),
  supersededOn: localDateColumn('superseded_on'),
  version: integer('version').notNull().default(1),
}, (t, { reference }) => [reference(t.reviewId, successionReview),
  uniqueIndex('succession_exit_risk_current_unique').on(t.organizationId, t.relationshipId).where(sql`${t.supersededOn} is null`)]);

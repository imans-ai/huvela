import { integer, jsonb, text } from 'drizzle-orm/pg-core';
import { classified, enumColumn, idColumn, localDateColumn, tenantTable } from '../../../db/schema/columns';
import type { Post, Proposal } from '../model';

export const successionPlan = tenantTable('succession_plan', {
  post: classified(jsonb('post').$type<Post>().notNull(), 'talent'),
  criteria: classified(jsonb('criteria').$type<string[]>().notNull(), 'talent'),
  rationale: classified(text('rationale').notNull(), 'talent'),
  declaredBy: classified(text('declared_by').notNull(), 'talent'),
  reviewBy: localDateColumn('review_by').notNull(),
  successorsWanted: integer('successors_wanted').notNull(),
  state: enumColumn('state', ['active', 'retired']).notNull(),
  version: integer('version').notNull().default(1),
});

export const successionProposal = tenantTable('succession_proposal', {
  proposerPersonId: classified(idColumn('proposer_person_id').notNull(), 'talent'),
  submission: classified(jsonb('submission').$type<Proposal>().notNull(), 'talent'),
  state: enumColumn('state', ['proposed', 'accepted', 'declined']).notNull(),
  version: integer('version').notNull().default(1),
});

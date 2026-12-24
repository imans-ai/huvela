import { boolean, integer, jsonb, text, unique } from 'drizzle-orm/pg-core';
import { classified, enumColumn, idColumn, localDateColumn, tenantTable } from '../../../db/schema/columns';
import type { Action } from '../model';
import { successionPlan } from '../plans/schema';
import { successionReview } from '../reviews/schema';

export const successionNomination = tenantTable('succession_nomination', {
  planId: idColumn('plan_id').notNull(),
  personId: classified(idColumn('person_id').notNull(), 'talent'),
  relationshipId: classified(idColumn('relationship_id').notNull(), 'talent'),
  readiness: classified(text('readiness').notNull(), 'talent'),
  justification: classified(text('justification').notNull(), 'talent'),
  emergencyCover: boolean('emergency_cover').notNull(),
  actions: classified(jsonb('actions').$type<Action[]>().notNull(), 'talent'),
  proposedBy: classified(text('proposed_by').notNull(), 'talent'),
  confirmedBy: classified(text('confirmed_by'), 'talent'),
  reviewBy: localDateColumn('review_by').notNull(),
  reviewId: idColumn('review_id'),
  contextChanged: boolean('context_changed').notNull().default(false),
  state: enumColumn('state', ['proposed', 'confirmed', 'withdrawn', 'lapsed', 'realised']).notNull(),
  version: integer('version').notNull().default(1),
}, (t, { reference }) => [reference(t.planId, successionPlan), reference(t.reviewId, successionReview),
  unique('succession_nomination_plan_person_unique').on(t.organizationId, t.planId, t.personId)]);

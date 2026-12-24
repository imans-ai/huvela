import { integer, text, unique } from 'drizzle-orm/pg-core';
import { classified, enumColumn, idColumn, localDateColumn, tenantTable } from '../../../db/schema/columns';
import { successionReview } from '../reviews/schema';

export const successionPool = tenantTable('succession_pool', {
  unitId: idColumn('unit_id').notNull(),
  name: classified(text('name').notNull(), 'talent'),
  purpose: classified(text('purpose').notNull(), 'talent'),
  ownerRelationshipId: classified(idColumn('owner_relationship_id').notNull(), 'talent'),
  reviewBy: localDateColumn('review_by').notNull(),
  version: integer('version').notNull().default(1),
}, t => [unique('succession_pool_unit_name_unique').on(t.organizationId, t.unitId, t.name)]);

export const successionPoolMembership = tenantTable('succession_pool_membership', {
  poolId: idColumn('pool_id').notNull(),
  personId: classified(idColumn('person_id').notNull(), 'talent'),
  relationshipId: classified(idColumn('relationship_id').notNull(), 'talent'),
  justification: classified(text('justification').notNull(), 'talent'),
  reviewId: idColumn('review_id'),
  startedOn: localDateColumn('started_on'),
  endedOn: localDateColumn('ended_on'),
  state: enumColumn('state', ['proposed', 'active', 'ended']).notNull(),
  version: integer('version').notNull().default(1),
}, (t, { reference }) => [reference(t.poolId, successionPool), reference(t.reviewId, successionReview),
  unique('succession_pool_membership_person_unique').on(t.organizationId, t.poolId, t.personId)]);

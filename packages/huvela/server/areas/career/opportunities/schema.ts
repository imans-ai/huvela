/**
 * Tables of operation group `opportunities` of the `career` area, in the `huvela` schema (ADR
 * 0013), prefixed `career_`. Re-exported by the area's `schema.ts`.
 */
import { boolean, integer, jsonb, text, unique } from 'drizzle-orm/pg-core';
import { classified, enumColumn, idColumn, localDateColumn, tenantTable } from '../../../db/schema/columns';
import type { Id } from '../../../kernel/ids';

export const opportunityKinds = ['project', 'temporary_cover', 'rotation', 'stretch', 'shadowing'] as const;
export const careerOpportunity = tenantTable('career_opportunity', {
  hostPersonId: classified(idColumn('host_person_id').notNull(), 'development'), hostRelationshipId: idColumn('host_relationship_id').notNull(),
  legalEntityId: idColumn('legal_entity_id').notNull(), title: text('title').notNull(), description: text('description').notNull(),
  kind: enumColumn('kind', opportunityKinds).notNull(), share: integer('share').notNull(), seats: integer('seats').notNull(),
  startsOn: localDateColumn('starts_on').notNull(), endsOn: localDateColumn('ends_on').notNull(), closesOn: localDateColumn('closes_on').notNull(),
  targetJobId: idColumn('target_job_id'), targetUnitId: idColumn('target_unit_id'), place: text('place'),
  competencyVersionIds: jsonb('competency_version_ids').$type<Id[]>().notNull().default([]),
  legalEntityIds: jsonb('legal_entity_ids').$type<Id[]>().notNull(), confidential: boolean('confidential').notNull(),
  release: enumColumn('release', ['approval', 'notice'] as const).notNull(),
  state: enumColumn('state', ['draft', 'published', 'selecting', 'filled', 'completed', 'cancelled'] as const).notNull(), version: integer('version').notNull().default(1),
});
export const careerInterestExpression = tenantTable('career_interest_expression', {
  opportunityId: idColumn('opportunity_id').notNull(), personId: classified(idColumn('person_id').notNull(), 'development'),
  relationshipId: idColumn('relationship_id').notNull(), legalEntityId: idColumn('legal_entity_id').notNull(),
  note: classified(text('note'), 'development'), reason: classified(text('reason'), 'development'),
  state: enumColumn('state', ['submitted', 'selected', 'not_selected', 'withdrawn'] as const).notNull(), version: integer('version').notNull().default(1),
}, (t, { reference }) => [reference(t.opportunityId, careerOpportunity), unique('career_interest_expression_person_unique').on(t.organizationId, t.opportunityId, t.personId)]);
export const careerParticipation = tenantTable('career_participation', {
  opportunityId: idColumn('opportunity_id').notNull(), expressionId: idColumn('expression_id').notNull(),
  personId: classified(idColumn('person_id').notNull(), 'development'), relationshipId: idColumn('relationship_id').notNull(), legalEntityId: idColumn('legal_entity_id').notNull(),
  releaseCaseId: idColumn('release_case_id'), movementId: idColumn('movement_id'), movementType: enumColumn('movement_type', ['transfer', 'job_change'] as const),
  startsOn: localDateColumn('starts_on').notNull(), endsOn: localDateColumn('ends_on').notNull(), share: integer('share').notNull(),
  hostStatement: classified(text('host_statement'), 'development'), personStatement: classified(text('person_statement'), 'development'),
  disagreement: boolean('disagreement').notNull().default(false),
  state: enumColumn('state', ['proposed', 'active', 'completed', 'ended_early', 'cancelled'] as const).notNull(), version: integer('version').notNull().default(1),
}, (t, { reference }) => [reference(t.opportunityId, careerOpportunity), reference(t.expressionId, careerInterestExpression), unique('career_participation_expression_unique').on(t.organizationId, t.expressionId)]);

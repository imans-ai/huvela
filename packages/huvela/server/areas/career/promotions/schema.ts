/**
 * Tables of operation group `promotions` of the `career` area, in the `huvela` schema (ADR 0013),
 * prefixed `career_`. Re-exported by the area's `schema.ts`.
 */
import { boolean, integer, jsonb, text, unique } from 'drizzle-orm/pg-core';
import { classified, enumColumn, idColumn, localDateColumn, tenantTable } from '../../../db/schema/columns';
import type { AuthorizedPayload } from '../../people';
import type { Condition, Finding } from './model';

export const careerPromotionPolicy = tenantTable('career_promotion_policy', {
  key: text('key').notNull(), enabled: boolean('enabled').notNull(), selfNomination: boolean('self_nomination').notNull(),
}, t => [unique('career_promotion_policy_key_unique').on(t.organizationId, t.key)]);

export const careerPromotionConditions = tenantTable('career_promotion_conditions', {
  targetId: idColumn('target_id').notNull(), kind: enumColumn('kind', ['job', 'level'] as const).notNull(), version: integer('version').notNull(),
}, t => [unique('career_promotion_conditions_target_unique').on(t.organizationId, t.kind, t.targetId)]);

export const careerPromotionConditionsVersion = tenantTable('career_promotion_conditions_version', {
  conditionsId: idColumn('conditions_id').notNull(), version: integer('version').notNull(), conditions: jsonb('conditions').$type<Condition[]>().notNull(),
}, (t, { reference }) => [reference(t.conditionsId, careerPromotionConditions), unique('career_promotion_conditions_version_unique').on(t.organizationId, t.conditionsId, t.version)]);

export const careerPromotionNomination = tenantTable('career_promotion_nomination', {
  personId: classified(idColumn('person_id').notNull(), 'employment'), relationshipId: idColumn('relationship_id').notNull(), legalEntityId: idColumn('legal_entity_id').notNull(),
  nominatedBy: text('nominated_by').notNull(), nominatorPersonId: idColumn('nominator_person_id'), justification: classified(text('justification').notNull(), 'employment'),
  targetJobId: classified(idColumn('target_job_id').notNull(), 'employment'), date: classified(localDateColumn('date').notNull(), 'employment'),
  origin: enumColumn('origin', ['manager', 'hr', 'self'] as const).notNull(),
  state: enumColumn('state', ['draft', 'pending', 'approved', 'declined', 'withdrawn', 'superseded_by_review'] as const).notNull(),
  version: integer('version').notNull().default(1), caseId: idColumn('case_id'), revision: text('revision'), movementId: idColumn('movement_id'),
  payload: classified(jsonb('payload').$type<AuthorizedPayload>(), 'employment'), payProposal: classified(jsonb('pay_proposal').$type<unknown>(), 'compensation'),
});

export const careerNominationFinding = tenantTable('career_nomination_finding', {
  caseId: idColumn('case_id'),
  nominationId: idColumn('nomination_id').notNull(), phase: enumColumn('phase', ['submission', 'decision'] as const).notNull(),
  evidenceClass: enumColumn('evidence_class', ['employment', 'performance', 'development'] as const).notNull(),
  finding: classified(jsonb('finding').$type<Finding>().notNull(), 'employment'),
  resultUse: classified(idColumn('result_use'), 'performance'),
}, (t, { reference }) => [reference(t.nominationId, careerPromotionNomination)]);

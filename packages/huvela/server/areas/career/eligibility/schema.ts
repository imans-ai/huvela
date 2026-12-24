/**
 * Tables of operation group `eligibility` of the `career` area, in the `huvela` schema (ADR 0013),
 * prefixed `career_`. Re-exported by the area's `schema.ts`.
 */
import { integer, jsonb, text, unique } from 'drizzle-orm/pg-core';
import { classified, enumColumn, idColumn, tenantTable } from '../../../db/schema/columns';
import type { EligibilityRule } from './domain/rules';

export const exceptionStates = ['pending', 'approved', 'rejected', 'returned', 'withdrawn', 'expired', 'cancelled'] as const;

export const careerEligibilityRule = tenantTable('career_eligibility_rule', {
  key: text('key').notNull(), rules: jsonb('rules').$type<EligibilityRule[]>().notNull(), version: integer('version').notNull().default(1),
}, t => [unique('career_eligibility_rule_key_unique').on(t.organizationId, t.key)]);

export const careerEligibilityException = tenantTable('career_eligibility_exception', {
  personId: classified(idColumn('person_id').notNull(), 'development'), relationshipId: idColumn('relationship_id').notNull(), legalEntityId: idColumn('legal_entity_id').notNull(),
  postingId: idColumn('posting_id').notNull(), caseId: idColumn('case_id'), reason: classified(text('reason').notNull(), 'development'),
  state: enumColumn('state', exceptionStates).notNull(), version: integer('version').notNull().default(1),
}, t => [unique('career_eligibility_exception_subject_unique').on(t.organizationId, t.postingId, t.relationshipId)]);

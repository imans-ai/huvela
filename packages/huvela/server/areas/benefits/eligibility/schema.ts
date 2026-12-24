import { text } from 'drizzle-orm/pg-core';
import { classified, enumColumn, idColumn, localDateColumn, tenantTable } from '../../../db/schema/columns';
import { benefitsPlan } from '../plans/schema';

export const EXCEPTION_DECISIONS = ['include', 'exclude'] as const;

export const benefitsEligibilityException = tenantTable('benefits_eligibility_exception', {
  planId: idColumn('plan_id').notNull(),
  legalEntityId: idColumn('legal_entity_id').notNull(),
  personId: classified(idColumn('person_id').notNull(), 'employment'),
  relationshipId: classified(idColumn('relationship_id').notNull(), 'employment'),
  from: localDateColumn('valid_from').notNull(),
  until: localDateColumn('valid_until'),
  decision: classified(enumColumn('decision', EXCEPTION_DECISIONS).notNull(), 'employment'),
  reason: classified(text('reason').notNull(), 'employment'),
  evidenceId: classified(idColumn('evidence_id'), 'employment'),
  authorUserId: text('author_user_id').notNull(),
}, (table, { reference }) => [reference(table.planId, benefitsPlan)]);

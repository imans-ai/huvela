import { jsonb, text, uniqueIndex } from 'drizzle-orm/pg-core';
import { classified, idColumn, localDateColumn, tenantTable } from '../../../db/schema/columns';
import type { RelationshipPredicate } from '../../../kernel/people-port';
import type { RequirementDue } from './ports';

export const learningRequirement = tenantTable('learning_requirement', {
  code: text('code').notNull(),
  certificationCode: text('certification_code').notNull(),
  effectiveFrom: localDateColumn('effective_from').notNull(),
  policy: jsonb('policy').$type<{ applicability: RelationshipPredicate[]; due: RequirementDue; exemptible: boolean }>().notNull(),
}, t => [uniqueIndex('learning_requirement_revision_unique').on(t.organizationId, t.code, t.effectiveFrom)]);

export const learningExemption = tenantTable('learning_exemption', {
  requirementId: idColumn('requirement_id').notNull(),
  relationshipId: classified(idColumn('relationship_id').notNull(), 'development'),
  personId: classified(idColumn('person_id').notNull(), 'development'),
  legalEntityId: idColumn('legal_entity_id').notNull(),
  from: localDateColumn('effective_from').notNull(),
  until: localDateColumn('until_on').notNull(),
  reason: classified(text('reason').notNull(), 'development'),
  evidenceId: classified(idColumn('evidence_id'), 'development'),
  decidedBy: classified(text('decided_by').notNull(), 'development'),
}, (t, { reference }) => [reference(t.requirementId, learningRequirement)]);

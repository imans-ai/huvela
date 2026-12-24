import { integer, jsonb, text, unique } from 'drizzle-orm/pg-core';
import { enumColumn, idColumn, localDateColumn, tenantTable } from '../../../db/schema/columns';
import { BENEFIT_KINDS, COUNTING_RULES, DELIVERIES, ENROLMENT_MODES, SOURCES, type PlanTerms } from './terms';

export const benefitsPlan = tenantTable('benefits_plan', {
  name: text('name').notNull(),
  kind: enumColumn('kind', BENEFIT_KINDS).notNull(),
  delivery: enumColumn('delivery', DELIVERIES).notNull(),
  regulatoryProfile: text('regulatory_profile'),
  version: integer('version').notNull().default(1),
});

export const benefitsPlanVersion = tenantTable('benefits_plan_version', {
  planId: idColumn('plan_id').notNull(),
  legalEntityId: idColumn('legal_entity_id').notNull(),
  from: localDateColumn('valid_from').notNull(),
  until: localDateColumn('valid_until'),
  source: enumColumn('source', SOURCES).notNull(),
  mode: enumColumn('mode', ENROLMENT_MODES).notNull(),
  counting: enumColumn('counting', COUNTING_RULES).notNull(),
  terms: jsonb('terms').$type<PlanTerms>().notNull(),
}, (table, { reference }) => [
  reference(table.planId, benefitsPlan),
  unique('benefits_plan_version_start_unique').on(table.organizationId, table.planId, table.legalEntityId, table.from),
]);

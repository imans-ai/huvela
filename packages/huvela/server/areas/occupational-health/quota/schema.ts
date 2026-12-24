/**
 * Tables of operation group `quota` of the `occupational-health` area, in the `huvela` schema (ADR
 * 0013), prefixed `ohealth_`. Re-exported by the area's `schema.ts`.
 */
import { text } from 'drizzle-orm/pg-core';
import { classified, enumColumn, idColumn, localDateColumn, tenantTable } from '../../../db/schema/columns';

const clinical = 'health_clinical';
export const quotaAssessment = tenantTable('ohealth_quota_assessment', {
  relationshipId: idColumn('relationship_id').notNull(),
  personId: idColumn('person_id').notNull(),
  legalEntityId: idColumn('legal_entity_id').notNull(),
  status: classified(enumColumn('status', ['eligible', 'not_eligible'] as const).notNull(), clinical),
  qualification: classified(enumColumn('qualification', ['certified_disability', 'rehabilitated'] as const), clinical),
  assessedOn: classified(localDateColumn('assessed_on').notNull(), clinical),
  validUntil: classified(localDateColumn('valid_until'), clinical),
  assessorName: classified(text('assessor_name').notNull(), clinical),
  assessorCouncil: classified(text('assessor_council').notNull(), clinical),
  assessorRegistration: classified(text('assessor_registration').notNull(), clinical),
  reportId: classified(idColumn('report_id').notNull(), clinical),
});

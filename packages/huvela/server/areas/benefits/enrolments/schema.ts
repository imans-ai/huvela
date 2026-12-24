import { integer, text, unique } from 'drizzle-orm/pg-core';
import { classified, enumColumn, idColumn, localDateColumn, tenantTable } from '../../../db/schema/columns';
import { benefitsPlan, benefitsPlanVersion } from '../plans/schema';

export const REQUEST_STATES = ['pending', 'approved', 'refused', 'withdrawn'] as const;
export const PARTICIPATION_STATES = ['active', 'suspended', 'ended'] as const;
export const CHANNELS = ['self', 'hr', 'automatic', 'choice'] as const;
export const CHANGE_KINDS = ['option_change', 'suspend', 'resume', 'end', 'dependant_add', 'dependant_remove'] as const;

export const benefitsEnrolment = tenantTable('benefits_enrolment', {
  planId: idColumn('plan_id').notNull(),
  planVersionId: idColumn('plan_version_id').notNull(),
  legalEntityId: idColumn('legal_entity_id').notNull(),
  personId: classified(idColumn('person_id').notNull(), 'employment'),
  relationshipId: classified(idColumn('relationship_id').notNull(), 'employment'),
  from: classified(localDateColumn('valid_from').notNull(), 'payroll_financial'),
  option: classified(text('option_code').notNull(), 'payroll_financial'),
  channel: classified(enumColumn('channel', CHANNELS).notNull(), 'employment'),
  channelRef: classified(text('channel_ref'), 'employment'),
  requestState: classified(enumColumn('request_state', REQUEST_STATES).notNull(), 'payroll_financial'),
  approvalCaseId: classified(idColumn('approval_case_id'), 'payroll_financial'),
  authorisationId: classified(idColumn('authorisation_id'), 'payroll_financial'),
  version: integer('version').notNull().default(1),
}, (table, { reference }) => [
  reference(table.planId, benefitsPlan),
  reference(table.planVersionId, benefitsPlanVersion),
  unique('benefits_enrolment_relationship_plan_unique').on(table.organizationId, table.relationshipId, table.planId),
]);

export const benefitsEnrolmentChange = tenantTable('benefits_enrolment_change', {
  enrolmentId: idColumn('enrolment_id').notNull(),
  from: classified(localDateColumn('valid_from').notNull(), 'payroll_financial'),
  kind: classified(enumColumn('kind', CHANGE_KINDS).notNull(), 'payroll_financial'),
  participation: classified(enumColumn('participation', PARTICIPATION_STATES).notNull(), 'payroll_financial'),
  option: classified(text('option_code').notNull(), 'payroll_financial'),
  reason: classified(text('reason').notNull(), 'payroll_financial'),
  designationId: classified(idColumn('designation_id'), 'personal_identity'),
}, (table, { reference }) => [
  reference(table.enrolmentId, benefitsEnrolment),
  unique('benefits_enrolment_change_start_unique').on(table.organizationId, table.enrolmentId, table.from),
]);

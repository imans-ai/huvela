import { integer, jsonb, text, unique } from 'drizzle-orm/pg-core';
import type { Id } from '../../../kernel/ids';
import type { LocalDate } from '../../../kernel/time';
import { classified, enumColumn, idColumn, localDateColumn, tenantTable } from '../../../db/schema/columns';
import { benefitsEnrolment } from '../enrolments/schema';

export const benefitsContinuationOffer = tenantTable('benefits_continuation_offer', {
  enrolmentId: idColumn('enrolment_id').notNull(),
  movementId: idColumn('movement_id').notNull(),
  personId: classified(idColumn('person_id').notNull(), 'employment'),
  relationshipId: classified(idColumn('relationship_id').notNull(), 'employment'),
  legalEntityId: idColumn('legal_entity_id').notNull(),
  endedOn: classified(localDateColumn('ended_on').notNull(), 'employment'),
  state: classified(enumColumn('state', ['needs_review', 'offered', 'accepted', 'declined', 'not_applicable', 'cancelled', 'expired']).notNull(), 'payroll_financial'),
  letterId: classified(idColumn('letter_id'), 'payroll_financial'),
  deliveredOn: classified(localDateColumn('delivered_on'), 'payroll_financial'),
  optionUntil: classified(localDateColumn('option_until'), 'payroll_financial'),
  answeredOn: classified(localDateColumn('answered_on'), 'payroll_financial'),
  reason: classified(text('reason'), 'payroll_financial'),
  contributionMonths: classified(integer('contribution_months'), 'payroll_financial'),
  contribution: classified(text('contribution_kind'), 'payroll_financial'),
  externalPremiums: classified(jsonb('external_premiums').$type<readonly { month: LocalDate; documentId: Id; versionId: Id }[]>(), 'payroll_financial'),
  modality: classified(text('termination_modality'), 'employment'),
  coverageUntil: classified(localDateColumn('coverage_until'), 'payroll_financial'),
  deliveryReference: classified(text('delivery_reference'), 'payroll_financial'),
  version: integer('version').notNull().default(1),
}, (table, { reference }) => [
  reference(table.enrolmentId, benefitsEnrolment),
  unique('benefits_continuation_offer_movement_enrolment_unique').on(table.organizationId, table.movementId, table.enrolmentId),
]);

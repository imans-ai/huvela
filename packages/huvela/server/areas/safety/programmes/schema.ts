import { boolean, integer, jsonb, text, unique } from 'drizzle-orm/pg-core';
import { classified, idColumn, localDateColumn, tenantTable } from '../../../db/schema/columns';
import type { Id } from '../../../kernel/ids';
import { timelineTable } from '../../../kernel/timeline';
import type { StatisticsSnapshot } from './statistics';
import type { SafetyMetricDefinition } from './ports';

export const safetyProfessional = tenantTable('safety_professional', {
  name: classified(text('name').notNull(), 'directory'),
  council: classified(text('council').notNull(), 'employment'),
  jurisdiction: text('jurisdiction').notNull(),
  number: classified(text('number').notNull(), 'employment'),
  speciality: text('speciality'),
  externalPartyId: idColumn('external_party_id'),
  personId: classified(idColumn('person_id'), 'directory'),
  from: localDateColumn('valid_from').notNull(),
  to: localDateColumn('valid_to'),
  evidenceId: idColumn('evidence_id'),
  verified: boolean('verified').notNull(),
  version: integer('version').notNull().default(1),
});

export interface SignerSnapshot { id: Id; name: string; council: string; jurisdiction: string; number: string }

export const safetyTechnicalDocument = tenantTable('safety_technical_document', {
  type: text('type').notNull(),
  legalEntityId: idColumn('legal_entity_id').notNull(),
  establishmentIds: jsonb('establishment_ids').$type<Id[]>().notNull(),
  documentId: idColumn('document_id').notNull(),
  documentVersionId: idColumn('document_version_id').notNull(),
  signer: classified(jsonb('signer').$type<SignerSnapshot>().notNull(), 'employment', 'directory'),
  issuedOn: localDateColumn('issued_on').notNull(),
  effectiveFrom: localDateColumn('effective_from').notNull(),
  reviewBy: localDateColumn('review_by'),
  signatureForm: text('signature_form').notNull(),
  audience: text('audience').$type<'covered_workers' | 'committee' | 'staff' | 'restricted'>().notNull(),
  supersedes: idColumn('supersedes'),
});

export const safetyHazardPay = timelineTable('safety_hazard_pay_condition', {
  groupVersionId: idColumn('group_version_id').notNull(),
  hazardCode: text('hazard_code').notNull(),
  payKind: text('pay_kind').$type<'unhealthy' | 'dangerous'>().notNull(),
  grade: text('grade').$type<'minimum' | 'medium' | 'maximum'>(),
  state: text('state').$type<'concluded' | 'none'>().notNull(),
  technicalDocumentId: idColumn('technical_document_id').notNull(),
  condition: text('condition'),
}, (t, { reference }) => [reference(t.technicalDocumentId, safetyTechnicalDocument)]);

export const safetyServiceAssignment = tenantTable('safety_service_assignment', {
  professionalId: idColumn('professional_id').notNull(),
  establishmentId: idColumn('establishment_id').notNull(),
  source: text('source').$type<'internal' | 'provider'>().notNull(),
  weeklyHours: integer('weekly_hours').notNull(),
  from: localDateColumn('starts_on').notNull(),
  until: localDateColumn('ends_on'),
  centralisation: text('centralisation'),
});

export const safetyPeriodicDuty = tenantTable('safety_periodic_duty', {
  establishmentId: idColumn('establishment_id').notNull(),
  legalEntityId: idColumn('legal_entity_id').notNull(),
  code: text('code').notNull(),
  from: localDateColumn('starts_on').notNull(),
  to: localDateColumn('ends_on').notNull(),
  due: localDateColumn('due_on').notNull(),
  evidenceIds: jsonb('evidence_ids').$type<Id[]>().notNull(),
  eventId: idColumn('event_id'),
  policyId: idColumn('policy_id'),
  certificationCode: text('certification_code'),
  state: text('state').$type<'open' | 'done' | 'not_applicable'>().notNull(),
  version: integer('version').notNull().default(1),
}, t => [unique('safety_periodic_duty_period_unique').on(t.organizationId, t.establishmentId, t.code, t.from)]);

export const safetyStatisticsPeriod = tenantTable('safety_statistics_period', {
  establishmentId: idColumn('establishment_id').notNull(),
  month: localDateColumn('month').notNull(),
  revision: integer('revision').notNull(),
  snapshot: jsonb('snapshot').$type<StatisticsSnapshot>().notNull(),
  correctionReason: text('correction_reason'),
}, t => [unique('safety_statistics_period_revision_unique').on(t.organizationId, t.establishmentId, t.month, t.revision)]);

export const safetyMetricSetting = tenantTable('safety_metric_setting', {
  definition: jsonb('definition').$type<SafetyMetricDefinition>().notNull(),
  version: integer('version').notNull().default(1),
}, t => [unique('safety_metric_setting_organization_unique').on(t.organizationId)]);

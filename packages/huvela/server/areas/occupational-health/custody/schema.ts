/**
 * Tables of operation group `custody` of the `occupational-health` area, in the `huvela` schema
 * (ADR 0013), prefixed `ohealth_`. Re-exported by the area's `schema.ts`.
 */
import { integer, text, unique } from 'drizzle-orm/pg-core';
import { classified, idColumn, localDateColumn, tenantTable } from '../../../db/schema/columns';

export const ohealthCustody = tenantTable('ohealth_custody', {
  legalEntityId: idColumn('legal_entity_id').notNull(),
  clinicId: idColumn('clinic_id'),
  custodian: classified(text('custodian').notNull(), 'directory'),
  contact: classified(text('contact').notNull(), 'directory'),
  from: localDateColumn('starts_on').notNull(),
  to: localDateColumn('ends_on'),
  successor: classified(text('successor'), 'directory'),
  handoverId: idColumn('handover_id'),
  version: integer('version').notNull().default(1),
}, t => [unique('ohealth_custody_entity_start').on(t.organizationId, t.legalEntityId, t.from)]);

export const ohealthAccidentAttestation = tenantTable('ohealth_accident_attestation', {
  reportId: classified(idColumn('report_id').notNull(), 'health_clinical'),
  legalEntityId: idColumn('legal_entity_id').notNull(),
  relationshipId: classified(idColumn('relationship_id').notNull(), 'health_clinical'),
  personId: classified(idColumn('person_id').notNull(), 'health_clinical'),
  documentId: classified(idColumn('document_id'), 'health_clinical'),
  diagnosisCode: classified(text('diagnosis_code'), 'health_clinical'),
  diagnosisTable: classified(text('diagnosis_table'), 'health_clinical'),
  physician: classified(text('physician'), 'health_clinical'),
  transcribedBy: classified(text('transcribed_by'), 'health_clinical'),
  status: text('status').$type<'missing' | 'complete' | 'held_by_provider'>().notNull(),
  version: integer('version').notNull(),
}, t => [unique('ohealth_accident_attestation_report').on(t.organizationId, t.reportId)]);

/**
 * Tables of operation group `exams` of the `occupational-health` area, in the `huvela` schema (ADR
 * 0013), prefixed `ohealth_`. Re-exported by the area's `schema.ts`.
 */
import { boolean, integer, jsonb, text, unique } from 'drizzle-orm/pg-core';
import { classified, enumColumn, idColumn, instantColumn, localDateColumn, tenantTable } from '../../../db/schema/columns';
import type { LocalDate } from '../../../kernel/time';
import { type ExamPurpose, purposes } from './ports';

const health = 'health_occupational';
export const examStates = ['required', 'scheduled', 'performed', 'concluded', 'exempt', 'cancelled'] as const;
export const appointmentStates = ['scheduled', 'attended', 'no_show', 'cancelled'] as const;
export interface Physician { name: string; council: string; registration: string; jurisdiction: string }
export interface Procedure { code: string; performedOn: LocalDate }

export const exam = tenantTable('ohealth_exam', {
  relationshipId: classified(idColumn('relationship_id').notNull(), health),
  personId: classified(idColumn('person_id').notNull(), health),
  legalEntityId: idColumn('legal_entity_id').notNull(),
  purpose: classified(enumColumn('purpose', purposes).notNull(), health),
  anchor: classified(text('anchor').notNull(), health),
  dueOn: classified(localDateColumn('due_on').notNull(), health),
  state: classified(enumColumn('state', examStates).notNull(), health),
  procedures: classified(jsonb('procedures').$type<Procedure[]>().notNull(), health),
  performedOn: classified(localDateColumn('performed_on'), health),
  periodicCoverage: classified(boolean('periodic_coverage').notNull(), health),
  clinicId: classified(idColumn('clinic_id'), health),
  referralId: classified(idColumn('referral_id'), health),
  providerReference: classified(text('provider_reference'), health),
  version: integer('version').notNull().default(1),
}, t => [unique('ohealth_exam_occasion_unique').on(t.organizationId, t.relationshipId, t.purpose, t.anchor)]);

export const appointment = tenantTable('ohealth_appointment', {
  examId: idColumn('exam_id').notNull(),
  at: classified(instantColumn('at').notNull(), health),
  place: classified(text('place').notNull(), health),
  state: classified(enumColumn('state', appointmentStates).notNull(), health),
  convocationId: classified(idColumn('convocation_id'), health),
}, (t, { reference }) => [reference(t.examId, exam)]);

export const protocol = tenantTable('ohealth_protocol_row', {
  groupVersionId: idColumn('group_version_id'),
  activity: text('activity'),
  legalEntityId: idColumn('legal_entity_id').notNull(),
  procedure: text('procedure').notNull(),
  purposes: jsonb('purposes').$type<ExamPurpose[]>().notNull(),
  months: integer('months').notNull(),
  programmeVersionId: idColumn('programme_version_id').notNull(),
  version: integer('version').notNull().default(1),
});

export const intervalOverride = tenantTable('ohealth_interval_override', {
  relationshipId: classified(idColumn('relationship_id').notNull(), health),
  months: classified(integer('months').notNull(), health),
  from: classified(localDateColumn('valid_from').notNull(), health),
  until: classified(localDateColumn('valid_until').notNull(), health),
  physician: classified(jsonb('physician').$type<Physician>().notNull(), health),
});

export const exemption = tenantTable('ohealth_exemption', {
  examId: idColumn('exam_id').notNull(),
  rule: classified(text('rule').notNull(), health),
  lastExamOn: classified(localDateColumn('last_exam_on').notNull(), health),
  endedOn: classified(localDateColumn('ended_on').notNull(), health),
  riskGrade: classified(integer('risk_grade').notNull(), health),
  confirmedBy: classified(text('confirmed_by').notNull(), health),
}, (t, { reference }) => [reference(t.examId, exam)]);

export const examException = tenantTable('ohealth_exception', {
  examId: idColumn('exam_id').notNull(),
  reasonClass: classified(text('reason_class').notNull(), health),
  note: classified(text('note').notNull(), health),
  evidenceId: classified(idColumn('evidence_id').notNull(), health),
  followUpOn: classified(localDateColumn('follow_up_on').notNull(), health),
  decidedBy: classified(text('decided_by').notNull(), health),
}, (t, { reference }) => [reference(t.examId, exam)]);

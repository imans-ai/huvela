/**
 * Tables of operation group `leaves` of the `time-off` area, in the `huvela` schema (ADR 0013),
 * prefixed `time_off_`. Re-exported by the area's `schema.ts`.
 *
 * The three layers of ADR 0032:
 *
 * - `time_off_certificate`: a medical certificate's administrative facts (received, issued on, days
 *   recommended, issuer and registration, review) are `health_occupational`; the file (a Document)
 *   is `health_clinical` and opened only on the certificates route.
 * - `time_off_clinical_record`: the diagnosis code with the patient's authorisation and the
 *   "continues absence X" link, `health_clinical`, kept apart from everything else.
 * - `time_off_benefit_case`, `time_off_return_case`, `time_off_parental_leave` and
 *   `time_off_protection_fact`: `health_occupational`; a Protection Fact's window is `time`, so a
 *   reader without the class sees "protected" and the window, never the reason.
 *
 * Every row names the Person, the Employment Relationship and its Legal Entity for access. The
 * Absence (`time_off_absence`, the `absences` group) is referenced by id and checked through the
 * group's operations, not by a foreign key across groups' migrations.
 */
import { boolean, index, integer, jsonb, text, unique } from 'drizzle-orm/pg-core';
import { classified, enumColumn, idColumn, instantColumn, localDateColumn, tenantTable } from '../../../db/schema/columns';
import type { DatasetPin } from '../../../kernel/country';
import {
  BENEFIT_STATES, CERTIFICATE_REVIEW_STATES, CERTIFICATE_SUBMITTERS, DENIAL_OUTCOMES, FITNESS_ANSWERS, type LeaveIssue, PARENTAL_EVENTS, PARENT_ROLES, PROTECTION_BASES,
  PROTECTION_SOURCES, PROTECTION_STATES, RETURN_CASE_REASONS, RETURN_CASE_STATES,
} from './domain/vocabulary';

/** The anchors every row of the group carries (access, export, erasure). */
const anchors = () => ({
  personId: idColumn('person_id').notNull(),
  relationshipId: idColumn('relationship_id').notNull(),
  legalEntityId: idColumn('legal_entity_id').notNull(),
});

export const certificateReviewModes = ['designated_reviewers', 'health_professionals_only'] as const;
export const timeOffCertificateSetting = tenantTable('time_off_certificate_setting', {
  mode: enumColumn('mode', certificateReviewModes).notNull(),
  version: integer('version').notNull().default(1),
}, table => [unique('time_off_certificate_setting_organization_unique').on(table.organizationId)]);

export const timeOffCertificate = tenantTable('time_off_certificate', {
  ...anchors(),
  /** The Absence it justifies; `null` until HR attaches it (a certificate sent before the absence was recorded). */
  absenceId: idColumn('absence_id'),
  submittedBy: enumColumn('submitted_by', CERTIFICATE_SUBMITTERS).notNull(),
  submittedByUserId: text('submitted_by_user_id'),
  receivedAt: instantColumn('received_at').notNull(),
  ...classified({
    issuedOn: localDateColumn('issued_on'),
    daysRecommended: integer('days_recommended'),
    periodFrom: localDateColumn('period_from'),
    periodTo: localDateColumn('period_to'),
    issuerName: text('issuer_name'),
    issuerRegistration: text('issuer_registration'),
    reviewState: enumColumn('review_state', CERTIFICATE_REVIEW_STATES).notNull(),
    /** What the reviewer asked for or why it was refused; never a diagnosis. */
    reviewNote: text('review_note'),
  }, 'health_occupational'),
  reviewedAt: instantColumn('reviewed_at'),
  reviewedBy: text('reviewed_by'),
  /** The certificate file, a Document; `null` when the person told of the absence and sends it later. */
  documentId: classified(idColumn('document_id'), 'health_clinical'),
  version: integer('version').notNull().default(1),
}, table => [
  index('time_off_certificate_relationship_idx').on(table.organizationId, table.relationshipId, table.receivedAt),
  index('time_off_certificate_absence_idx').on(table.organizationId, table.absenceId),
  index('time_off_certificate_state_idx').on(table.organizationId, table.reviewState),
]);

export const timeOffClinicalRecord = tenantTable('time_off_clinical_record', {
  ...anchors(),
  absenceId: idColumn('absence_id').notNull(),
  ...classified({
    /** The diagnosis code, only with the patient's express authorisation (CFM 2.381/2024). */
    diagnosisCode: text('diagnosis_code'),
    diagnosisAuthorised: boolean('diagnosis_authorised').notNull().default(false),
    /** "Continues absence X": an earlier spell of the same cause, for the 60-day aggregation. */
    continuesAbsenceId: idColumn('continues_absence_id'),
  }, 'health_clinical'),
  recordedBy: text('recorded_by'),
  version: integer('version').notNull().default(1),
}, table => [
  unique('time_off_clinical_record_absence_unique').on(table.organizationId, table.absenceId),
]);

export const timeOffBenefitCase = tenantTable('time_off_benefit_case', {
  ...anchors(),
  absenceId: idColumn('absence_id').notNull(),
  ...classified({
    /** The pack's benefit kind (`temporary_incapacity`, `temporary_incapacity_accident`). */
    benefitKind: text('benefit_kind').notNull(),
    state: enumColumn('state', BENEFIT_STATES).notNull(),
    /** The first day a benefit is due (the pack's split). */
    dueFrom: localDateColumn('due_from'),
    protocol: text('protocol'),
    requestedOn: localDateColumn('requested_on'),
    decidedOn: localDateColumn('decided_on'),
    grantedFrom: localDateColumn('granted_from'),
    /** The end the decision announced, if any. */
    grantedUntil: localDateColumn('granted_until'),
    ceasedOn: localDateColumn('ceased_on'),
    denialOutcome: enumColumn('denial_outcome', DENIAL_OUTCOMES),
    note: text('note'),
    evidenceDocumentId: idColumn('evidence_document_id'),
  }, 'health_occupational'),
  version: integer('version').notNull().default(1),
}, table => [
  unique('time_off_benefit_case_absence_unique').on(table.organizationId, table.absenceId),
  index('time_off_benefit_case_state_idx').on(table.organizationId, table.legalEntityId, table.state),
]);

export const timeOffReturnCase = tenantTable('time_off_return_case', {
  ...anchors(),
  absenceId: idColumn('absence_id').notNull(),
  ...classified({
    state: enumColumn('state', RETURN_CASE_STATES).notNull(),
    reason: enumColumn('reason', RETURN_CASE_REASONS).notNull(),
    fitness: enumColumn('fitness', FITNESS_ANSWERS).notNull(),
    openedOn: localDateColumn('opened_on').notNull(),
    decidedOn: localDateColumn('decided_on'),
    note: text('note'),
  }, 'health_occupational'),
  version: integer('version').notNull().default(1),
}, table => [
  index('time_off_return_case_absence_idx').on(table.organizationId, table.absenceId),
  index('time_off_return_case_state_idx').on(table.organizationId, table.legalEntityId, table.state),
]);

export const timeOffParentalLeave = tenantTable('time_off_parental_leave', {
  ...anchors(),
  absenceId: idColumn('absence_id').notNull(),
  ...classified({
    event: enumColumn('event', PARENTAL_EVENTS).notNull(),
    role: enumColumn('role', PARENT_ROLES).notNull(),
    expectedOn: localDateColumn('expected_on'),
    eventOn: localDateColumn('event_on'),
    extensionRequested: boolean('extension_requested').notNull().default(false),
    hospitalisationFrom: localDateColumn('hospitalisation_from'),
    dischargedOn: localDateColumn('discharged_on'),
    extraDays: integer('extra_days').notNull().default(0),
    statutoryDays: integer('statutory_days').notNull(),
    extensionDays: integer('extension_days').notNull().default(0),
    /** The pack's open points about this leave, shown to HR. */
    issues: jsonb('issues').$type<LeaveIssue[]>().notNull().default([]),
  }, 'health_occupational'),
  /** The certificate of the event or the court decision, a Document. */
  evidenceDocumentId: classified(idColumn('evidence_document_id'), 'personal_identity'),
  /** The datasets the computation read. */
  pins: jsonb('pins').$type<DatasetPin[]>().notNull().default([]),
  version: integer('version').notNull().default(1),
}, table => [
  unique('time_off_parental_leave_absence_unique').on(table.organizationId, table.absenceId),
]);

export const timeOffProtectionFact = tenantTable('time_off_protection_fact', {
  ...anchors(),
  /** The leave it derives from; `null` for a pregnancy notice given before any leave. */
  absenceId: idColumn('absence_id'),
  ...classified({
    basis: enumColumn('basis', PROTECTION_BASES).notNull(),
    confirmedOn: localDateColumn('confirmed_on'),
    expectedOn: localDateColumn('expected_on'),
    ruleKey: text('rule_key'),
    issues: jsonb('issues').$type<LeaveIssue[]>().notNull().default([]),
    evidenceDocumentId: idColumn('evidence_document_id'),
    note: text('note'),
  }, 'health_occupational'),
  ...classified({
    windowFrom: localDateColumn('window_from').notNull(),
    /** `null` while the end depends on a date not known yet. */
    windowTo: localDateColumn('window_to'),
  }, 'time'),
  state: enumColumn('state', PROTECTION_STATES).notNull(),
  source: enumColumn('source', PROTECTION_SOURCES).notNull(),
  pins: jsonb('pins').$type<DatasetPin[]>().notNull().default([]),
  confirmedAt: instantColumn('confirmed_at'),
  confirmedBy: text('confirmed_by'),
  version: integer('version').notNull().default(1),
}, table => [
  index('time_off_protection_fact_relationship_idx').on(table.organizationId, table.relationshipId, table.windowFrom),
  index('time_off_protection_fact_absence_idx').on(table.organizationId, table.absenceId),
]);

/** Row types, for the group's reads. */
export type CertificateRow = typeof timeOffCertificate.$inferSelect;
export type BenefitCaseRow = typeof timeOffBenefitCase.$inferSelect;
export type ReturnCaseRow = typeof timeOffReturnCase.$inferSelect;
export type ParentalLeaveRow = typeof timeOffParentalLeave.$inferSelect;
export type ProtectionFactRow = typeof timeOffProtectionFact.$inferSelect;
export type ClinicalRecordRow = typeof timeOffClinicalRecord.$inferSelect;

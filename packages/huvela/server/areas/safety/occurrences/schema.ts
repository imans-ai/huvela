import { sql } from 'drizzle-orm';
import { boolean, integer, jsonb, text, unique, uniqueIndex } from 'drizzle-orm/pg-core';
import { classified, idColumn, instantColumn, localDateColumn, tenantTable } from '../../../db/schema/columns';
import type { Id } from '../../../kernel/ids';
import type { AccidentDeadline, Kind, Consequence, Reportability } from './ports';
import type { Cause, Party, Witness } from './domain';

export const reportedChoices = ['hurt', 'near_miss', 'hazard', 'damage', 'commuting', 'work_refusal'] as const;
export type ReportedAs = typeof reportedChoices[number];
export type OccurrenceState = 'reported' | 'triaged' | 'closed' | 'dismissed' | 'duplicate' | 'referred';

export const safetyOccurrence = tenantTable('safety_occurrence', {
  legalEntityId: idColumn('legal_entity_id').notNull(),
  establishmentId: idColumn('establishment_id').notNull(),
  environmentId: idColumn('environment_id'),
  reportedAs: text('reported_as').$type<ReportedAs>(),
  kind: text('kind').$type<Kind>(),
  on: localDateColumn('occurred_on').notNull(),
  occurredAt: instantColumn('occurred_at'),
  endedAt: instantColumn('ended_at'),
  discoveredOn: localDateColumn('discovered_on').notNull(),
  reportedAt: instantColumn('reported_at').notNull(),
  place: text('place'),
  account: classified(text('account'), 'employment'),
  measures: classified(text('measures'), 'employment'),
  sceneDocuments: classified(jsonb('scene_documents').$type<Id[]>().notNull(), 'employment'),
  groupVersions: jsonb('group_versions').$type<Id[]>().notNull(),
  consequence: classified(text('consequence').$type<Consequence>(), 'health_occupational'),
  accidentDeadline: jsonb('accident_deadline').$type<AccidentDeadline>(),
  potentialSeverity: text('potential_severity'),
  codes: classified(jsonb('codes').$type<Record<string, string>>(), 'health_occupational'),
  parties: classified(jsonb('parties').$type<Party[]>().notNull(), 'employment', 'health_occupational'),
  witnesses: classified(jsonb('witnesses').$type<Witness[]>().notNull(), 'employment'),
  managerRelationshipId: idColumn('manager_relationship_id'),
  investigationNeed: text('investigation_need').$type<'required' | 'recommended' | 'optional'>(),
  state: text('state').$type<OccurrenceState>().notNull(),
  resolution: classified(text('resolution'), 'employment'),
  duplicateOf: idColumn('duplicate_of'),
  version: integer('version').notNull(),
});

export const safetyOccurrenceReporter = tenantTable('safety_occurrence_reporter', {
  occurrenceId: idColumn('occurrence_id').notNull(),
  userId: classified(text('user_id').notNull(), 'employment'),
  personId: classified(idColumn('person_id'), 'employment'),
  onBehalfOf: classified(idColumn('on_behalf_of'), 'employment'),
}, (t, { reference }) => [reference(t.occurrenceId, safetyOccurrence), unique('safety_occurrence_reporter_unique').on(t.organizationId, t.occurrenceId)]);

export const safetyReferredText = tenantTable('safety_referred_text', {
  occurrenceId: idColumn('occurrence_id').notNull(),
  body: classified(text('body').notNull(), 'employment'),
  disposeAt: instantColumn('dispose_at').notNull(),
}, (t, { reference }) => [reference(t.occurrenceId, safetyOccurrence), unique('safety_referred_text_unique').on(t.organizationId, t.occurrenceId)]);

export const safetyInvestigation = tenantTable('safety_investigation', {
  occurrenceId: idColumn('occurrence_id').notNull(),
  team: classified(jsonb('team').$type<Id[]>().notNull(), 'employment'),
  method: text('method'),
  timeline: classified(jsonb('timeline').$type<{ on: string; fact: string }[]>(), 'employment'),
  evidence: classified(jsonb('evidence').$type<Id[]>(), 'employment'),
  conclusion: classified(text('conclusion'), 'employment'),
  measures: classified(text('measures'), 'employment'),
  waiver: classified(text('waiver'), 'employment'),
  closedAt: instantColumn('closed_at'),
  version: integer('version').notNull(),
}, (t, { reference }) => [reference(t.occurrenceId, safetyOccurrence), unique('safety_investigation_unique').on(t.organizationId, t.occurrenceId)]);

export const safetyCause = tenantTable('safety_cause', {
  investigationId: idColumn('investigation_id').notNull(),
  cause: classified(jsonb('cause').$type<Cause>().notNull(), 'employment'),
}, (t, { reference }) => [reference(t.investigationId, safetyInvestigation)]);

export const safetyOccurrenceReviewTrigger = tenantTable('safety_occurrence_review_trigger', {
  investigationId: idColumn('investigation_id').notNull(),
  technicalDocumentId: idColumn('technical_document_id').notNull(),
  groupVersionIds: jsonb('group_version_ids').$type<Id[]>().notNull(),
  reviewed: boolean('reviewed').notNull(),
}, (t, { reference }) => [reference(t.investigationId, safetyInvestigation)]);

export const safetyReportabilityDecision = tenantTable('safety_reportability_decision', {
  occurrenceId: idColumn('occurrence_id').notNull(),
  relationshipId: classified(idColumn('relationship_id').notNull(), 'health_occupational'),
  personId: classified(idColumn('person_id').notNull(), 'health_occupational'),
  legalEntityId: idColumn('legal_entity_id').notNull(),
  decision: classified(text('decision').$type<Reportability>().notNull(), 'health_occupational'),
  basis: classified(text('basis').notNull(), 'health_occupational'),
  ruleVersion: text('rule_version').notNull(),
  decidedBy: classified(text('decided_by').notNull(), 'employment'),
  supersedesId: idColumn('supersedes_id'),
  revision: integer('revision').notNull(),
}, (t, { reference }) => [reference(t.occurrenceId, safetyOccurrence), unique('safety_reportability_revision').on(t.organizationId, t.occurrenceId, t.relationshipId, t.revision)]);

export type AccidentReportKind = 'initial' | 'reopening' | 'death';
export type AccidentReportState = 'draft' | 'ready' | 'handed_over' | 'receipt_recorded' | 'rejected';
export const safetyAccidentReport = tenantTable('safety_accident_report', {
  occurrenceId: idColumn('occurrence_id').notNull(),
  relationshipId: classified(idColumn('relationship_id').notNull(), 'health_occupational'),
  personId: classified(idColumn('person_id').notNull(), 'health_occupational'),
  legalEntityId: idColumn('legal_entity_id').notNull(),
  decisionId: idColumn('decision_id').notNull(),
  kind: text('kind').$type<AccidentReportKind>().notNull(),
  initialReportId: idColumn('initial_report_id'),
  at: instantColumn('fact_at').notNull(),
  dueOn: localDateColumn('due_on').notNull(),
  deadline: jsonb('deadline').$type<AccidentDeadline>().notNull(),
  codes: classified(jsonb('codes').$type<Record<string, string>>().notNull(), 'health_occupational'),
  state: text('state').$type<AccidentReportState>().notNull(),
  packageReference: classified(text('package_reference'), 'employment'),
  receipt: classified(text('receipt'), 'employment'),
  rejection: classified(text('rejection'), 'employment'),
  absenceId: classified(idColumn('absence_id'), 'health_occupational'),
  timeAway: classified(boolean('time_away').notNull(), 'health_occupational'),
  version: integer('version').notNull(),
}, (t, { reference }) => [
  reference(t.occurrenceId, safetyOccurrence), reference(t.decisionId, safetyReportabilityDecision),
  uniqueIndex('safety_accident_report_single_kind').on(t.organizationId, t.occurrenceId, t.relationshipId, t.kind).where(sql`${t.kind} IN ('initial', 'death')`),
  unique('safety_accident_report_absence_unique').on(t.organizationId, t.relationshipId, t.absenceId),
]);

export const safetyReportDelivery = tenantTable('safety_report_delivery', {
  reportId: idColumn('report_id').notNull(),
  role: text('recipient_role').notNull(),
  name: classified(text('recipient_name').notNull(), 'employment'),
  channel: text('channel').notNull(),
  on: localDateColumn('delivered_on').notNull(),
  evidenceId: classified(idColumn('evidence_id').notNull(), 'employment'),
}, (t, { reference }) => [reference(t.reportId, safetyAccidentReport)]);

export const safetyAccidentFinding = tenantTable('safety_accident_finding', {
  absenceId: classified(idColumn('absence_id').notNull(), 'health_occupational'),
  relationshipId: classified(idColumn('relationship_id').notNull(), 'health_occupational'),
  personId: classified(idColumn('person_id').notNull(), 'health_occupational'),
  legalEntityId: idColumn('legal_entity_id').notNull(),
  occurrenceId: idColumn('occurrence_id'),
  finding: classified(text('finding').$type<'decide_reportability' | 'review_nexus' | 'propose_reopening'>().notNull(), 'health_occupational'),
}, t => [unique('safety_accident_finding_absence').on(t.organizationId, t.absenceId)]);

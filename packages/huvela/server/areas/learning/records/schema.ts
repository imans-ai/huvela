/**
 * Tables of operation group `records` of the `learning` area, in the `huvela` schema (ADR 0013),
 * prefixed `learning_`. Re-exported by the area's `schema.ts`.
 */
import { sql } from 'drizzle-orm';
import { boolean, check, index, integer, jsonb, text, uniqueIndex } from 'drizzle-orm/pg-core';
import { classified, idColumn, instantColumn, localDateColumn, tenantTable } from '../../../db/schema/columns';
import { learningItemVersion, learningSession } from '../catalogue/schema';
import { learningEnrolment } from '../delivery/schema';
import type { ActivityOutcome } from './domain/completion';
import type { scoreQuiz } from './domain/quiz';
import type { AttendanceMark, RecordSnapshot } from './model';

export const learningAttendance = tenantTable('learning_attendance', {
  sessionId: idColumn('session_id').notNull(),
  sessionDateId: idColumn('session_date_id').notNull(),
  relationshipId: classified(idColumn('relationship_id').notNull(), 'development'),
  personId: classified(idColumn('person_id').notNull(), 'development'),
  legalEntityId: idColumn('legal_entity_id').notNull(),
  revision: integer('revision').notNull(),
  mark: classified(jsonb('mark').$type<AttendanceMark>().notNull(), 'development'),
  recordedBy: classified(text('recorded_by').notNull(), 'development'),
}, (table, { reference }) => [
  reference(table.sessionId, learningSession),
  uniqueIndex('learning_attendance_revision_unique').on(table.organizationId, table.sessionId, table.sessionDateId, table.relationshipId, table.revision),
]);

export const learningActivityResult = tenantTable('learning_activity_result', {
  sessionId: idColumn('session_id'),
  enrolmentId: classified(idColumn('enrolment_id'), 'development'),
  relationshipId: classified(idColumn('relationship_id').notNull(), 'development'),
  personId: classified(idColumn('person_id').notNull(), 'development'),
  activityKey: classified(text('activity_key').notNull(), 'development'),
  revision: integer('revision').notNull(),
  outcome: classified(text('outcome').$type<ActivityOutcome>().notNull(), 'development'),
  evidenceId: classified(idColumn('evidence_id'), 'development'),
  source: classified(text('source').$type<'staff' | 'evaluator' | 'player'>().notNull(), 'development'),
  recordedBy: classified(text('recorded_by').notNull(), 'development'),
}, (table, { reference }) => [
  reference(table.sessionId, learningSession),
  reference(table.enrolmentId, learningEnrolment),
  check('learning_activity_result_owner_check', sql`num_nonnulls(${table.sessionId}, ${table.enrolmentId}) = 1`),
  uniqueIndex('learning_activity_result_revision_unique').on(table.organizationId, table.sessionId, table.relationshipId, table.activityKey, table.revision),
  uniqueIndex('learning_player_result_revision_unique').on(table.organizationId, table.enrolmentId, table.activityKey, table.revision),
]);

export const learningTrainingRecord = tenantTable('learning_training_record', {
  sessionId: classified(idColumn('session_id'), 'development'),
  enrolmentId: classified(idColumn('enrolment_id'), 'development'),
  itemVersionId: classified(idColumn('item_version_id'), 'development'),
  relationshipId: classified(idColumn('relationship_id').notNull(), 'development'),
  personId: classified(idColumn('person_id').notNull(), 'development'),
  legalEntityId: idColumn('legal_entity_id').notNull(),
  completedOn: classified(localDateColumn('completed_on').notNull(), 'development'),
  source: classified(text('source').$type<'session' | 'correction' | 'import' | 'player'>().notNull(), 'development'),
  recordedBy: classified(text('recorded_by').notNull(), 'development'),
  snapshot: classified(jsonb('snapshot').$type<RecordSnapshot>().notNull(), 'development'),
  supersedesId: classified(idColumn('supersedes_id'), 'development'),
  importRef: classified(text('import_ref'), 'development'),
}, (table, { reference }) => [
  reference(table.sessionId, learningSession),
  reference(table.enrolmentId, learningEnrolment),
  reference(table.itemVersionId, learningItemVersion),
  uniqueIndex('learning_training_record_supersedes_unique').on(table.organizationId, table.supersedesId),
  uniqueIndex('learning_training_record_import_unique').on(table.organizationId, table.importRef),
  index('learning_training_record_person_idx').on(table.organizationId, table.personId, table.completedOn),
  uniqueIndex('learning_player_record_unique').on(table.organizationId, table.enrolmentId).where(sql`${table.supersedesId} is null`),
]);

export const learningQuizAttempt = tenantTable('learning_quiz_attempt', {
  enrolmentId: classified(idColumn('enrolment_id').notNull(), 'development'),
  personId: classified(idColumn('person_id').notNull(), 'development'),
  activityKey: classified(text('activity_key').notNull(), 'development'),
  number: integer('number').notNull(),
  collectionId: classified(idColumn('collection_id').notNull(), 'development'),
  admissionId: classified(idColumn('admission_id').notNull(), 'development'),
  result: classified(jsonb('result').$type<ReturnType<typeof scoreQuiz> & { feedback: { id: string; correct: boolean; text?: string }[] }>(), 'development'),
}, (table, { reference }) => [
  reference(table.enrolmentId, learningEnrolment),
  uniqueIndex('learning_quiz_attempt_number_unique').on(table.organizationId, table.enrolmentId, table.activityKey, table.number),
]);

export const learningPlayerAccess = tenantTable('learning_player_access', {
  enrolmentId: classified(idColumn('enrolment_id').notNull(), 'development'),
  itemVersionId: classified(idColumn('item_version_id').notNull(), 'development'),
  personId: classified(idColumn('person_id').notNull(), 'development'),
  activityKey: classified(text('activity_key').notNull(), 'development'),
  openedAt: classified(instantColumn('opened_at').notNull(), 'development'),
  distance: boolean('distance').notNull(),
  requestId: classified(idColumn('request_id'), 'development'),
}, (table, { reference }) => [
  reference(table.enrolmentId, learningEnrolment),
  reference(table.itemVersionId, learningItemVersion),
  index('learning_player_access_enrolment_idx').on(table.organizationId, table.enrolmentId, table.openedAt),
]);

export const learningCertificate = tenantTable('learning_certificate', {
  recordId: idColumn('record_id').notNull(),
  documentId: classified(idColumn('document_id').notNull(), 'development'),
  versionId: classified(idColumn('version_id').notNull(), 'development'),
  verificationCode: classified(text('verification_code').notNull(), 'development'),
}, (table, { reference }) => [
  reference(table.recordId, learningTrainingRecord),
  uniqueIndex('learning_certificate_record_unique').on(table.organizationId, table.recordId),
  uniqueIndex('learning_certificate_verification_unique').on(table.organizationId, table.verificationCode),
]);

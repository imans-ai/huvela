/**
 * Tables of operation group `reviews` of the `performance` area (ADR
 * 0100, ADR 0102), in the `huvela` schema (ADR 0013), prefixed `performance_`. Re-exported by the
 * area's `schema.ts`.
 *
 * - `performance_review_form`: a generated form of one Relation in one cycle, deduplicated by the
 *   hash of its canonical item set, with the questionnaire version and identified Collection its
 *   answers are stored in (the engine's; no foreign key across modules) and the form as performance
 *   reads it (sections, items, points, the competency behind each item).
 * - `performance_review_rater`: one rater of one review: the Person, the Relation, the form, the
 *   Admission, and the rater's state. For a Person without a user account the self rater is
 *   `not_available`.
 * - `performance_conclusion`: an immutable revision of the Reviewing Manager's Conclusion: summary,
 *   Decided Rating with its justification, the suggestion it was made against, the approval case.
 * - `performance_result_version`: an immutable result version sealed at release: the Computed
 *   Value, the suggested, decided and final labels, the Result Explanation, what the Result
 *   Document showed, and the Document version and Acceptance request.
 */
import { isNull, sql } from 'drizzle-orm';
import { check, index, integer, jsonb, text, unique, uniqueIndex } from 'drizzle-orm/pg-core';
import { classified, enumColumn, idColumn, instantColumn, tenantTable } from '../../../db/schema/columns';
import type { Id } from '../../../kernel/ids';
import { RATING_OUTCOMES, performanceCycle, performanceReview } from '../cycles/schema';
import { type FormView, RELATIONS } from '../templates/domain/definition';
import type { GoalSnapshot } from '../templates/domain/goals';
import type { Explanation, ReleasedContent } from './domain/result';

export const RATER_STATES = [
  'proposed', 'confirmed', 'invited', 'in_progress', 'submitted', 'not_included', 'declined', 'withdrawn', 'not_answered', 'not_available',
] as const;
export type RaterState = (typeof RATER_STATES)[number];
export const DECLINE_REASONS = ['not_enough_exposure', 'conflict_of_interest', 'workload', 'other'] as const;
export const RATER_SOURCES = ['pinned', 'automatic', 'nominated_by_reviewee', 'added_by_manager', 'added_by_hr'] as const;

export const performanceReviewGoalSnapshot = tenantTable('performance_review_goal_snapshot', {
  reviewId: idColumn('review_id').notNull(),
  takenAt: instantColumn('taken_at').notNull(),
  snapshot: classified(jsonb('snapshot').$type<GoalSnapshot>().notNull(), 'performance'),
}, (table, { reference }) => [
  reference(table.reviewId, performanceReview),
  unique('performance_review_goal_snapshot_review_unique').on(table.organizationId, table.reviewId),
]);

export const performanceReviewForm = tenantTable('performance_review_form', {
  cycleId: idColumn('cycle_id').notNull(),
  reviewId: idColumn('review_id'),
  relation: enumColumn('relation', RELATIONS).notNull(),
  formHash: text('form_hash').notNull(),
  questionnaireVersionId: idColumn('questionnaire_version_id').notNull(),
  collectionId: idColumn('collection_id').notNull(),
  form: jsonb('form').$type<FormView>().notNull(),
}, (table, { reference }) => [
  reference(table.cycleId, performanceCycle),
  reference(table.reviewId, performanceReview),
  unique('performance_review_form_review_unique').on(table.organizationId, table.reviewId),
  uniqueIndex('performance_review_form_hash_unique').on(table.organizationId, table.cycleId, table.relation, table.formHash).where(isNull(table.reviewId)),
]);

export const performanceReviewRater = tenantTable('performance_review_rater', {
  reviewId: idColumn('review_id').notNull(),
  formId: idColumn('form_id'),
  personId: idColumn('person_id').notNull(),
  relation: enumColumn('relation', RELATIONS).notNull(),
  state: classified(enumColumn('state', RATER_STATES).notNull(), 'performance'),
  /** Why the rater cannot answer (`no_access`: no user account). */
  unavailableReason: classified(text('unavailable_reason'), 'performance'),
  admissionId: idColumn('admission_id'),
  source: classified(enumColumn('source', RATER_SOURCES).notNull().default('pinned'), 'performance'),
  noticeVersion: classified(text('notice_version'), 'performance'),
  declineReason: classified(enumColumn('decline_reason', DECLINE_REASONS), 'performance'),
  submittedCount: classified(integer('submitted_count').notNull().default(0), 'performance'),
  submittedAt: classified(instantColumn('submitted_at'), 'performance'),
  /** Why HR returned the last submission, while it waits for a new one. */
  returnedReason: classified(text('returned_reason'), 'performance'),
  recognitionIds: classified(jsonb('recognition_ids').$type<Id[]>().notNull().default(sql`'[]'::jsonb`), 'performance'),
  version: integer('version').notNull().default(1),
}, (table, { reference }) => [
  reference(table.reviewId, performanceReview),
  reference(table.formId, performanceReviewForm),
  unique('performance_review_rater_unique').on(table.organizationId, table.reviewId, table.personId),
  index('performance_review_rater_person_idx').on(table.organizationId, table.personId),
]);

export const performanceConclusion = tenantTable('performance_conclusion', {
  sectionRatings: classified(jsonb('section_ratings').$type<Readonly<Record<string, string | null>>>(), 'performance'),
  potential: classified(jsonb('potential').$type<{ rating: string; answers: Record<string, number>; justification: string }>(), 'talent'),
  reviewId: idColumn('review_id').notNull(),
  revision: integer('revision').notNull(),
  summary: classified(text('summary').notNull(), 'performance'),
  decidedCode: classified(text('decided_code'), 'performance'),
  justification: classified(text('justification'), 'performance'),
  /** The suggestion the Decided Rating was chosen against, and the value behind it. */
  suggestedCode: classified(text('suggested_code'), 'performance'),
  computedValue: classified(text('computed_value'), 'performance'),
  authorPersonId: classified(idColumn('author_person_id').notNull(), 'directory'),
  approvalCaseId: idColumn('approval_case_id'),
  submittedAt: instantColumn('submitted_at').notNull(),
}, (table, { reference }) => [
  reference(table.reviewId, performanceReview),
  unique('performance_conclusion_revision_unique').on(table.organizationId, table.reviewId, table.revision),
  check('performance_conclusion_revision_check', sql`"revision" >= 1`),
]);

export const AMENDMENT_REASONS = ['contest', 'data_error', 'rater_set', 'redaction'] as const;
export const CONTEST_GROUNDS = ['factual_error', 'missing_evidence', 'procedure_not_followed', 'other'] as const;
export const CONTEST_STATES = ['open', 'upheld', 'changed', 'reassess', 'closed'] as const;

export const performanceResultVersion = tenantTable('performance_result_version', {
  amendmentReason: classified(enumColumn('amendment_reason', AMENDMENT_REASONS), 'performance'),
  calibratedCode: classified(text('calibrated_code'), 'performance'),
  reviewId: idColumn('review_id').notNull(),
  number: integer('number').notNull(),
  conclusionId: idColumn('conclusion_id').notNull(),
  computedValue: classified(text('computed_value'), 'performance'),
  suggestedCode: classified(text('suggested_code'), 'performance'),
  decidedCode: classified(text('decided_code'), 'performance'),
  finalCode: classified(text('final_code'), 'performance'),
  ratingOutcome: classified(enumColumn('rating_outcome', RATING_OUTCOMES).notNull(), 'performance'),
  explanation: classified(jsonb('explanation').$type<Explanation>().notNull(), 'performance'),
  content: classified(jsonb('content').$type<ReleasedContent>().notNull(), 'performance'),
  documentId: idColumn('document_id'),
  documentVersionId: idColumn('document_version_id'),
  acceptanceRequestId: idColumn('acceptance_request_id'),
  releasedAt: instantColumn('released_at').notNull(),
  releasedBy: classified(text('released_by').notNull(), 'directory'),
}, (table, { reference }) => [
  reference(table.reviewId, performanceReview),
  reference(table.conclusionId, performanceConclusion),
  unique('performance_result_version_number_unique').on(table.organizationId, table.reviewId, table.number),
  check('performance_result_version_number_check', sql`"number" >= 1`),
]);

export const performanceResultContest = tenantTable('performance_result_contest', {
  reviewId: idColumn('review_id').notNull(),
  resultVersionId: idColumn('result_version_id').notNull(),
  caseId: idColumn('case_id').notNull(),
  ground: classified(enumColumn('ground', CONTEST_GROUNDS).notNull(), 'performance'),
  text: classified(text('text').notNull(), 'performance'),
  state: classified(enumColumn('state', CONTEST_STATES).notNull(), 'performance'),
  openedAt: instantColumn('opened_at').notNull(),
  decidedAt: instantColumn('decided_at'),
  reasoning: classified(text('reasoning'), 'performance'),
  files: classified(jsonb('files').$type<{ id: Id; versionId: Id; name: string }[]>(), 'performance'),
  reassessmentReviewId: idColumn('reassessment_review_id'),
}, (table, { reference }) => [
  reference(table.reviewId, performanceReview),
  reference(table.resultVersionId, performanceResultVersion),
  unique('performance_result_contest_case_unique').on(table.organizationId, table.caseId),
  unique('performance_result_contest_reassessment_unique').on(table.organizationId, table.reassessmentReviewId),
  index('performance_result_contest_version_idx').on(table.organizationId, table.resultVersionId),
]);

export const performanceResultUse = tenantTable('performance_result_use', {
  resultVersionId: idColumn('result_version_id').notNull(),
  consumer: classified(text('consumer').notNull(), 'performance'),
  purpose: classified(text('purpose').notNull(), 'performance'),
  referenceKind: classified(text('reference_kind').notNull(), 'performance'),
  referenceId: classified(idColumn('reference_id').notNull(), 'performance'),
  recordedAt: instantColumn('recorded_at').notNull(),
  recordedBy: classified(text('recorded_by').notNull(), 'directory'),
}, (table, { reference }) => [
  reference(table.resultVersionId, performanceResultVersion),
  unique('performance_result_use_reference_unique').on(table.organizationId, table.consumer, table.referenceKind, table.referenceId),
  index('performance_result_use_version_idx').on(table.organizationId, table.resultVersionId),
]);

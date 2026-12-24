/**
 * Tables of operation group `evaluation` of the `recruiting` area, in the `huvela` schema (ADR
 * 0013), prefixed `recruiting_`. Re-exported by the area's `schema.ts`.
 *
 * - `recruiting_interview_kit`: an Interview Kit: its name, the language it is written in, the
 *   guidance for the interviewer and its questions, every one it ever had (a question left out is
 *   retired and hidden, never removed). Not about a person.
 * - `recruiting_interview_kit_version` (immutable): one published version of a kit, with the
 *   questionnaire version it was published as and the identified Collection its scorecards are
 *   answered in (class `recruitment`, answers recorded on behalf under `huvela.recruiting.manage`;
 *   ADR 0074). Both are the questionnaire kernel's, referenced by id.
 * - `recruiting_interview`: an Interview of a Candidacy at a stage, rescheduled in place as a
 *   revision of the same id: its calendar UID never changes and its sequence grows.
 * - `recruiting_interview_revision` (immutable): each scheduling, rescheduling and cancellation.
 * - `recruiting_interview_participant`: its interviewers (Persons of the hiring team) and named
 *   outside attendees (text, no access).
 * - `recruiting_evaluation_round`: the scorecards of one Candidacy at one stage, answered on one
 *   kit version; open until every scorecard is in or the lead recruiter closes it.
 * - `recruiting_scorecard`: the request to one evaluator (who, by when, the engine's admission about
 *   the round) and its state; the answers are the engine's response about the round.
 * - `recruiting_decision` (immutable): a Decision on a Candidacy at a `decision` stage, with the
 *   capacity it was taken in, the people present, the rationale and the scorecards that existed.
 *
 * Everything about the candidate and their evaluation is `recruitment`: the selection record of
 * ADR 0072, whose declaration covers these tables and whose handlers export and erase them.
 */
import { boolean, index, integer, jsonb, text, unique, uniqueIndex } from 'drizzle-orm/pg-core';
import { classified, enumColumn, idColumn, instantColumn, localDateColumn, tenantTable, timeZoneColumn } from '../../../db/schema/columns';
import type { Id } from '../../../kernel/ids';
import { recruitingCandidacy } from '../candidacies/schema';
import type { MessageLocale } from '../messages/domain/render';
import type { PublicationEvidence } from '../openings/publication';
import { TEAM_ROLES } from '../openings/domain/model';
import { recruitingOpeningStage } from '../openings/schema';
import type { CriterionBinding } from './bindings';
import {
  DECIDER_ROLES, DECISION_OUTCOMES, INTERVIEW_MODES, INTERVIEW_STATES, type KitQuestion, NO_SHOW_PARTIES, PARTICIPANT_ROLES, ROUND_STATES, SCORECARD_STATES,
} from './domain/model';

export const recruitingInterviewKit = tenantTable('recruiting_interview_kit', {
  name: text('name').notNull(),
  locale: text('locale').$type<MessageLocale>().notNull(),
  guidance: text('guidance'),
  questions: jsonb('questions').$type<readonly KitQuestion[]>().notNull(),
  /** The questionnaire key the kit is published under (`recruiting.kit_<n>`). */
  questionnaireKey: text('questionnaire_key').notNull(),
  active: boolean('active').notNull().default(true),
  /** The number of the kit's current version. */
  latest: integer('latest').notNull().default(1),
  createdBy: text('created_by').notNull(),
  version: integer('version').notNull().default(1),
});

export const recruitingInterviewKitVersion = tenantTable('recruiting_interview_kit_version', {
  kitId: idColumn('kit_id').notNull(),
  number: integer('number').notNull(),
  name: text('name').notNull(),
  locale: text('locale').$type<MessageLocale>().notNull(),
  guidance: text('guidance'),
  questions: jsonb('questions').$type<readonly KitQuestion[]>().notNull(),
  questionnaireVersionId: idColumn('questionnaire_version_id').notNull(),
  collectionId: idColumn('collection_id').notNull(),
  publication: jsonb('publication').$type<PublicationEvidence>(),
  createdBy: text('created_by').notNull(),
}, (table, { reference }) => [
  reference(table.kitId, recruitingInterviewKit),
  uniqueIndex('recruiting_interview_kit_version_number_unique').on(table.organizationId, table.kitId, table.number),
]);

export const recruitingInterview = tenantTable('recruiting_interview', {
  candidacyId: idColumn('candidacy_id').notNull(),
  openingId: idColumn('opening_id').notNull(),
  stageId: idColumn('stage_id').notNull(),
  personId: classified(idColumn('person_id').notNull(), 'recruitment'),
  legalEntityId: idColumn('legal_entity_id').notNull(),
  unitId: idColumn('unit_id').notNull(),
  startsAt: instantColumn('starts_at').notNull(),
  timeZone: timeZoneColumn('time_zone').notNull(),
  durationMinutes: integer('duration_minutes').notNull(),
  mode: enumColumn('mode', INTERVIEW_MODES).notNull(),
  workLocationId: idColumn('work_location_id'),
  ...classified({
    place: text('place'),
    link: text('link'),
    cancelReason: text('cancel_reason'),
  }, 'recruitment'),
  organiserPersonId: classified(idColumn('organiser_person_id'), 'recruitment'),
  state: enumColumn('state', INTERVIEW_STATES).notNull().default('scheduled'),
  noShowParty: enumColumn('no_show_party', NO_SHOW_PARTIES),
  outcomeAt: instantColumn('outcome_at'),
  outcomeBy: text('outcome_by'),
  calendarUid: text('calendar_uid').notNull(),
  sequence: integer('sequence').notNull().default(0),
  createdBy: text('created_by').notNull(),
  version: integer('version').notNull().default(1),
}, (table, { reference }) => [
  reference(table.candidacyId, recruitingCandidacy),
  reference(table.stageId, recruitingOpeningStage),
  index('recruiting_interview_candidacy_idx').on(table.organizationId, table.candidacyId),
]);

export const recruitingInterviewRevision = tenantTable('recruiting_interview_revision', {
  interviewId: idColumn('interview_id').notNull(),
  sequence: integer('sequence').notNull(),
  state: enumColumn('state', INTERVIEW_STATES).notNull(),
  startsAt: instantColumn('starts_at').notNull(),
  timeZone: timeZoneColumn('time_zone').notNull(),
  durationMinutes: integer('duration_minutes').notNull(),
  mode: enumColumn('mode', INTERVIEW_MODES).notNull(),
  ...classified({
    place: text('place'),
    link: text('link'),
    reason: text('reason'),
  }, 'recruitment'),
  at: instantColumn('at').notNull(),
  actor: text('actor').notNull(),
}, (table, { reference }) => [
  reference(table.interviewId, recruitingInterview),
  index('recruiting_interview_revision_interview_idx').on(table.organizationId, table.interviewId),
]);

export const recruitingInterviewParticipant = tenantTable('recruiting_interview_participant', {
  interviewId: idColumn('interview_id').notNull(),
  role: enumColumn('role', PARTICIPANT_ROLES).notNull(),
  ...classified({
    personId: idColumn('person_id'),
    outsideName: text('outside_name'),
  }, 'recruitment'),
}, (table, { reference }) => [
  reference(table.interviewId, recruitingInterview),
  index('recruiting_interview_participant_interview_idx').on(table.organizationId, table.interviewId),
  index('recruiting_interview_participant_person_idx').on(table.organizationId, table.personId),
]);

export const recruitingEvaluationRound = tenantTable('recruiting_evaluation_round', {
  candidacyId: idColumn('candidacy_id').notNull(),
  stageId: idColumn('stage_id').notNull(),
  kitVersionId: idColumn('kit_version_id').notNull(),
  criterionBindings: jsonb('criterion_bindings').$type<readonly CriterionBinding[]>(),
  interviewId: idColumn('interview_id'),
  state: enumColumn('state', ROUND_STATES).notNull().default('open'),
  releasedAt: instantColumn('released_at'),
  releasedBy: text('released_by'),
  closeReason: classified(text('close_reason'), 'recruitment'),
  createdBy: text('created_by').notNull(),
  version: integer('version').notNull().default(1),
}, (table, { reference }) => [
  reference(table.candidacyId, recruitingCandidacy),
  reference(table.stageId, recruitingOpeningStage),
  reference(table.kitVersionId, recruitingInterviewKitVersion),
  reference(table.interviewId, recruitingInterview),
  uniqueIndex('recruiting_evaluation_round_stage_unique').on(table.organizationId, table.candidacyId, table.stageId),
]);

export const recruitingScorecard = tenantTable('recruiting_scorecard', {
  roundId: idColumn('round_id').notNull(),
  candidacyId: idColumn('candidacy_id').notNull(),
  interviewId: idColumn('interview_id'),
  evaluatorPersonId: classified(idColumn('evaluator_person_id').notNull(), 'recruitment'),
  evaluatorRole: enumColumn('evaluator_role', TEAM_ROLES),
  /** The questionnaire admission of the evaluator about the round. */
  admissionId: idColumn('admission_id').notNull(),
  dueOn: localDateColumn('due_on'),
  state: enumColumn('state', SCORECARD_STATES).notNull().default('requested'),
  submittedAt: instantColumn('submitted_at'),
  /** Recorded by staff on the evaluator's behalf (a paper scorecard). */
  onBehalf: boolean('on_behalf').notNull().default(false),
  requestedBy: text('requested_by').notNull(),
  version: integer('version').notNull().default(1),
}, (table, { reference }) => [
  reference(table.roundId, recruitingEvaluationRound),
  reference(table.candidacyId, recruitingCandidacy),
  reference(table.interviewId, recruitingInterview),
  uniqueIndex('recruiting_scorecard_evaluator_unique').on(table.organizationId, table.roundId, table.evaluatorPersonId),
  index('recruiting_scorecard_candidacy_idx').on(table.organizationId, table.candidacyId),
  index('recruiting_scorecard_evaluator_idx').on(table.organizationId, table.evaluatorPersonId),
]);

export const recruitingAssessment = tenantTable('recruiting_assessment', {
  candidacyId: idColumn('candidacy_id').notNull(),
  provider: text('provider').notNull(),
  status: classified(enumColumn('status', ['requested', 'completed', 'expired']).notNull(), 'recruitment'),
  documentId: classified(idColumn('document_id'), 'recruitment'),
  at: instantColumn('at').notNull(),
}, (table, { reference }) => [reference(table.candidacyId, recruitingCandidacy, { onDelete: 'cascade' })]);

export const recruitingAssessmentProvider = tenantTable('recruiting_assessment_provider', {
  legalEntityId: idColumn('legal_entity_id').notNull(),
  provider: text('provider').notNull(),
  enabled: boolean('enabled').notNull(),
  classification: jsonb('classification').$type<AssessmentClassification>(),
  recordedBy: text('recorded_by').notNull(),
  recordedAt: instantColumn('recorded_at').notNull(),
}, table => [unique('recruiting_assessment_provider_scope_unique').on(table.organizationId, table.legalEntityId, table.provider)]);

export interface AssessmentClassification {
  readonly kind: 'psychological_test' | 'not_psychological_test';
  readonly reference: string;
  readonly professional?: { readonly name: string; readonly region: string; readonly number: string; readonly verifiedOn: string };
}

export const recruitingDecision = tenantTable('recruiting_decision', {
  candidacyId: idColumn('candidacy_id').notNull(),
  stageId: idColumn('stage_id').notNull(),
  outcome: enumColumn('outcome', DECISION_OUTCOMES).notNull(),
  decidedAs: enumColumn('decided_as', DECIDER_ROLES).notNull(),
  policyRevision: integer('policy_revision').notNull().default(1),
  serial: integer('serial').notNull().default(0),
  ...classified({
    deciderPersonId: idColumn('decider_person_id').notNull(),
    present: jsonb('present').$type<readonly Id[]>().notNull(),
    rationale: text('rationale'),
    conflictNote: text('conflict_note'),
    scorecardIds: jsonb('scorecard_ids').$type<readonly Id[]>().notNull(),
  }, 'recruitment'),
  sittingOn: localDateColumn('sitting_on'),
  at: instantColumn('at').notNull(),
  recordedBy: text('recorded_by').notNull(),
}, (table, { reference }) => [
  reference(table.candidacyId, recruitingCandidacy),
  reference(table.stageId, recruitingOpeningStage),
  index('recruiting_decision_candidacy_idx').on(table.organizationId, table.candidacyId),
]);

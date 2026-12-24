/**
 * Tables of operation group `candidacies` of the `recruiting` area, in the `huvela` schema (ADR
 * 0013), prefixed `recruiting_`. Re-exported by the area's `schema.ts`.
 *
 * - `recruiting_candidacy`: a Person × an Opening, one per pair ever (a merge folds the absorbed
 *   Person's into the survivor's, `folded_into_id`). It copies the Opening's Legal Entity and unit,
 *   so the access module reaches it by Grant scope and the reach source `recruiting.candidacy`
 *   gives one row per Candidacy (ADR 0071). `number` is its order of arrival in the Opening, the
 *   code shown while the identity is hidden.
 * - `recruiting_candidacy_submission` (immutable): what was submitted, as submitted: the CV version
 *   and a snapshot of the profile's professional fields at that moment.
 * - `recruiting_candidacy_transition` (immutable): every creation, move, close, reopen and past
 *   hire with the stages and their kinds, the stage's position and the pipeline revision at that
 *   time, the outcome and reason, and the warning a move carried. The metrics read these.
 * - `recruiting_candidacy_note`: append-only notes with a visibility; a retraction hides a note
 *   from the thread and keeps it (the retraction columns are the only change ever made).
 * - `recruiting_candidacy_pause`: every span a flag was up, "on hold" with its
 *   reason and review date or "waiting for the candidate"; the stage clock leaves those days out.
 *   The Candidacy carries the flags that are up now.
 * - `recruiting_bulk_operation`: one bulk call: who, what, and the report of
 *   each item by Candidacy id and rule code, never a name. Transitions and pauses it made name it.
 *
 * Everything about the candidate is `recruitment`: the selection record of ADR 0072, one privacy
 * record instance per Candidacy.
 */
import { sql } from 'drizzle-orm';
import { index, integer, jsonb, text, uniqueIndex } from 'drizzle-orm/pg-core';
import { classified, enumColumn, idColumn, instantColumn, localDateColumn, tenantTable } from '../../../db/schema/columns';
import type { Id } from '../../../kernel/ids';
import { CLOSE_OUTCOMES, STAGE_KINDS } from '../configuration/domain/model';
import { recruitingCloseReason } from '../configuration/schema';
import { recruitingOpening, recruitingOpeningStage } from '../openings/schema';
import type { PublishedRule } from '../openings/posting-content';
import type { ProfileContent } from '../talent/domain/profile';
import { BULK_ACTIONS, type BulkItemReport } from './domain/bulk';
import { PAUSE_KINDS } from './domain/clocks';
import { CANDIDACY_ORIGINS, CANDIDACY_STATES, CLOSE_INITIATORS, NOTE_VISIBILITIES, TRANSITION_EVENTS, WITHDRAWAL_MEANS } from './domain/model';

/** A bare column name, for a partial index's condition. */
const column = (name: string) => sql`${sql.identifier(name)}`;

export const recruitingBulkOperation = tenantTable('recruiting_bulk_operation', {
  action: enumColumn('action', BULK_ACTIONS).notNull(),
  actor: text('actor').notNull(),
  itemCount: integer('item_count').notNull(),
  applied: integer('applied').notNull().default(0),
  refused: integer('refused').notNull().default(0),
  report: jsonb('report').$type<readonly BulkItemReport[]>().notNull().default([]),
  startedAt: instantColumn('started_at').notNull(),
  finishedAt: instantColumn('finished_at'),
});

export const recruitingCandidacy = tenantTable('recruiting_candidacy', {
  openingId: idColumn('opening_id').notNull(),
  personId: classified(idColumn('person_id').notNull(), 'recruitment'),
  legalEntityId: idColumn('legal_entity_id').notNull(),
  unitId: idColumn('unit_id').notNull(),
  number: integer('number').notNull(),
  ...classified({
    origin: enumColumn('origin', CANDIDACY_ORIGINS).notNull(),
    source: text('source'),
  }, 'recruitment'),
  state: enumColumn('state', CANDIDACY_STATES).notNull().default('active'),
  stageId: idColumn('stage_id').notNull(),
  stageEnteredAt: instantColumn('stage_entered_at').notNull(),
  outcome: enumColumn('outcome', CLOSE_OUTCOMES),
  closeReasonId: idColumn('close_reason_id'),
  ...classified({
    closeNote: text('close_note'),
    cannotInformReason: text('cannot_inform_reason'),
    pastHireReason: text('past_hire_reason'),
  }, 'recruitment'),
  closedBy: enumColumn('closed_by', CLOSE_INITIATORS),
  closedAt: instantColumn('closed_at'),
  cannotInformAt: instantColumn('cannot_inform_at'),
  /** The relationship a recorded past hire links, referenced by id. */
  hiredRelationshipId: idColumn('hired_relationship_id'),
  /** The id reserved as a past hire's accepted Offer, which consumes the Slot; no Offer row has it. */
  pastHireOfferId: idColumn('past_hire_offer_id'),
  /** Set when a merge folded this Candidacy into the survivor's on the same Opening. */
  foldedIntoId: idColumn('folded_into_id'),
  /** On hold now: since when, why and when to review it; the pause table keeps every span. */
  holdSince: instantColumn('hold_since'),
  holdReason: classified(text('hold_reason'), 'recruitment'),
  holdReviewOn: localDateColumn('hold_review_on'),
  /** Waiting for the candidate now, since when. */
  waitingSince: instantColumn('waiting_since'),
  createdBy: text('created_by').notNull(),
  version: integer('version').notNull().default(1),
}, (table, { reference }) => [
  reference(table.openingId, recruitingOpening),
  reference(table.stageId, recruitingOpeningStage),
  reference(table.closeReasonId, recruitingCloseReason),
  uniqueIndex('recruiting_candidacy_person_unique').on(table.organizationId, table.openingId, table.personId).where(sql`${column('folded_into_id')} is null`),
  index('recruiting_candidacy_person_idx').on(table.organizationId, table.personId),
  index('recruiting_candidacy_opening_idx').on(table.organizationId, table.openingId, table.state),
]);

export const recruitingCandidacySubmission = tenantTable('recruiting_candidacy_submission', {
  candidacyId: idColumn('candidacy_id').notNull(),
  number: integer('number').notNull(),
  at: instantColumn('at').notNull(),
  postingVersionId: idColumn('posting_version_id'),
  admissionId: classified(idColumn('admission_id'), 'recruitment'),
  ...classified({
    cvDocumentId: idColumn('cv_document_id'),
    cvVersionId: idColumn('cv_version_id'),
    profile: jsonb('profile').$type<ProfileContent | null>(),
  }, 'recruitment'),
  recordedBy: text('recorded_by').notNull(),
}, (table, { reference }) => [
  reference(table.candidacyId, recruitingCandidacy),
  index('recruiting_candidacy_submission_candidacy_idx').on(table.organizationId, table.candidacyId),
]);

export const REQUIREMENT_FLAG_STATES = ['open', 'confirmed', 'overridden', 'cleared'] as const;

export const recruitingRequirementFlag = tenantTable('recruiting_requirement_flag', {
  candidacyId: idColumn('candidacy_id').notNull(),
  submissionId: idColumn('submission_id').notNull(),
  ...classified({ rule: jsonb('rule').$type<PublishedRule>().notNull(), answer: text('answer').notNull() }, 'recruitment'),
  state: enumColumn('state', REQUIREMENT_FLAG_STATES).notNull().default('open'),
  decidedBy: text('decided_by'),
  decidedAt: instantColumn('decided_at'),
}, (table, { reference }) => [
  reference(table.candidacyId, recruitingCandidacy, { onDelete: 'cascade' }),
  index('recruiting_requirement_flag_candidacy_idx').on(table.organizationId, table.candidacyId),
]);

export const recruitingCandidacyTransition = tenantTable('recruiting_candidacy_transition', {
  candidacyId: idColumn('candidacy_id').notNull(),
  event: enumColumn('event', TRANSITION_EVENTS).notNull(),
  at: instantColumn('at').notNull(),
  actor: text('actor').notNull(),
  fromStageId: idColumn('from_stage_id'),
  fromKind: enumColumn('from_kind', STAGE_KINDS),
  toStageId: idColumn('to_stage_id'),
  toKind: enumColumn('to_kind', STAGE_KINDS),
  /** The position of the stage reached among the Opening's stages, and the pipeline revision then. */
  toOrdinal: integer('to_ordinal'),
  pipelineRevision: integer('pipeline_revision').notNull(),
  outcome: enumColumn('outcome', CLOSE_OUTCOMES),
  closeReasonId: idColumn('close_reason_id'),
  ...classified({
    reason: text('reason'),
    means: enumColumn('means', WITHDRAWAL_MEANS),
  }, 'recruitment'),
  warning: enumColumn('warning', ['backward', 'skip'] as const),
  /** The bulk operation that made it, if one did. */
  bulkOperationId: idColumn('bulk_operation_id'),
}, (table, { reference }) => [
  reference(table.candidacyId, recruitingCandidacy),
  reference(table.bulkOperationId, recruitingBulkOperation),
  index('recruiting_candidacy_transition_candidacy_idx').on(table.organizationId, table.candidacyId),
]);

export const recruitingCandidacyPause = tenantTable('recruiting_candidacy_pause', {
  candidacyId: idColumn('candidacy_id').notNull(),
  kind: enumColumn('kind', PAUSE_KINDS).notNull(),
  fromAt: instantColumn('from_at').notNull(),
  /** When the flag was lowered; `null` while it is up. */
  toAt: instantColumn('to_at'),
  reason: classified(text('reason'), 'recruitment'),
  reviewOn: localDateColumn('review_on'),
  setBy: text('set_by').notNull(),
  endedBy: text('ended_by'),
  bulkOperationId: idColumn('bulk_operation_id'),
}, (table, { reference }) => [
  reference(table.candidacyId, recruitingCandidacy),
  reference(table.bulkOperationId, recruitingBulkOperation),
  index('recruiting_candidacy_pause_candidacy_idx').on(table.organizationId, table.candidacyId),
]);

export const recruitingCandidateRecord = tenantTable('recruiting_candidate_record', {
  candidacyId: idColumn('candidacy_id').notNull(),
  at: instantColumn('at').notNull(),
  actor: text('actor').notNull(),
  kind: enumColumn('kind', ['declaration', 'accommodation', 'correction', 'reconsideration']).notNull(),
  details: classified(jsonb('details').$type<SelectionTrail>(), 'recruitment'),
  protectedDetails: classified(jsonb('protected_details').$type<ProtectedSelection>(), 'protected'),
}, (table, { reference }) => [
  reference(table.candidacyId, recruitingCandidacy, { onDelete: 'cascade' }),
]);

export type SelectionTrail
  = | { readonly means: string; readonly description: string; readonly submissionId: Id | null; readonly flagId: Id | null; readonly answer: string | null }
    | { readonly means: string; readonly requestedAt: string; readonly grounds: string; readonly outcome: 'upheld' | 'reopened'; readonly rationale: string; readonly requestId: Id | null };

export type ProtectedSelection
  = | { readonly targetGroup: string; readonly declared: boolean; readonly means: string }
    | { readonly options: readonly AccommodationOption[] };

export const ACCOMMODATION_OPTIONS = ['interpreter', 'accessible_venue', 'extra_time', 'accessible_material'] as const;
type AccommodationOption = (typeof ACCOMMODATION_OPTIONS)[number];

export const recruitingCandidacyNote = tenantTable('recruiting_candidacy_note', {
  candidacyId: idColumn('candidacy_id').notNull(),
  author: text('author').notNull(),
  authorPersonId: idColumn('author_person_id'),
  visibility: enumColumn('visibility', NOTE_VISIBILITIES).notNull(),
  body: classified(text('body').notNull(), 'recruitment'),
  retractedAt: instantColumn('retracted_at'),
  retractedBy: text('retracted_by'),
  retractionReason: classified(text('retraction_reason'), 'recruitment'),
}, (table, { reference }) => [
  reference(table.candidacyId, recruitingCandidacy),
  index('recruiting_candidacy_note_candidacy_idx').on(table.organizationId, table.candidacyId),
]);

/**
 * Tables of operation group `cycles` of the `performance` area,
 * in the `huvela` schema (ADR 0013), prefixed `performance_`. Re-exported by the area's
 * `schema.ts`.
 *
 * - `performance_cycle`: a Review Cycle: name, origin, the pinned template version, the Assessment
 *   Period, the stage dates, its eligibility rule (its own rule record over the typed relationship
 *   predicates) and the hash of the population it was launched with.
 * - Programme cycles and reviews: a programme's cycle gathers one anchor month; its reviews carry
 *   the template version pinned at enrolment, their own stage dates and the anchor occurrence they
 *   were enrolled for (unique per programme and relationship).
 * - `performance_review`: one Performance Review of one Employment Relationship in a cycle, with
 *   what it pins at launch (Job, unit, Establishment, Legal Entity, Reviewing Manager, competency
 *   profile, what the eligibility rule matched) and its life: state, Conclusion and result
 *   pointers, rating outcome, acknowledgement, conversation, flags.
 *
 * People, relationships, Legal Entities, Jobs and units belong to other modules: no foreign key to
 * them. The review's facts are `performance` (ADR 0104); its pins are `employment`.
 */
import { index, integer, jsonb, text, unique } from 'drizzle-orm/pg-core';
import { classified, enumColumn, idColumn, instantColumn, localDateColumn, tenantTable, timeZoneColumn } from '../../../db/schema/columns';
import type { Id } from '../../../kernel/ids';
import type { RelationshipPredicate } from '../../../kernel/people-port';
import type { FormCompetency } from '../templates/domain/definition';
import { performanceReviewProgramme, performanceTemplateVersion } from '../templates/schema';

export const CYCLE_ORIGINS = ['calendar', 'programme', 'ad_hoc'] as const;
export type CycleOrigin = (typeof CYCLE_ORIGINS)[number];

export const CYCLE_STATES = ['draft', 'scheduled', 'running', 'closed', 'cancelled'] as const;
export type CycleState = (typeof CYCLE_STATES)[number];

export const REVIEW_STATES = ['pending', 'nominating', 'collecting', 'concluding', 'calibrating', 'ready', 'released', 'interrupted', 'cancelled'] as const;
export type ReviewState = (typeof REVIEW_STATES)[number];

export const RATING_OUTCOMES = ['rated', 'without_rating', 'not_applicable'] as const;
export type RatingOutcome = (typeof RATING_OUTCOMES)[number];

export const CONCLUSION_STATES = ['none', 'awaiting_approval', 'approved', 'returned'] as const;
export type ConclusionState = (typeof CONCLUSION_STATES)[number];

export const ACKNOWLEDGEMENTS = ['pending', 'acknowledged', 'declined', 'elapsed', 'unavailable'] as const;
export type Acknowledgement = (typeof ACKNOWLEDGEMENTS)[number];

/** The closed set of flags of a review. */
export const REVIEW_FLAGS = [
  'no_reviewing_manager', 'manager_changed', 'insufficient_input', 'insufficient_nominees', 'manager_answer_missing', 'away', 'context_changed', 'anchor_moved',
] as const;
export type ReviewFlag = (typeof REVIEW_FLAGS)[number];

/** A cycle's eligibility rule, checked by the cycle's commands. */
export interface StoredEligibility {
  /** All must hold for the same relationship on the reference date. */
  readonly predicates: readonly RelationshipPredicate[];
  /** Admitted on or before this date; none: any. */
  readonly admittedOnOrBefore: string | null;
  readonly include: readonly string[];
  readonly exclude: readonly string[];
}

/** The cycle's stage dates: Local Dates read in the cycle's zone. */
export interface StoredSchedule {
  readonly reminder?: 'standard' | 'light' | 'off';
  readonly acknowledgementDays?: number;
  readonly contestDays?: number;
  readonly answeringDue: string;
  readonly answeringCutoff: string;
  readonly conclusionDue: string;
  readonly releaseFrom: string;
  readonly releaseUntil: string;
}

export const performanceCycle = tenantTable('performance_cycle', {
  name: text('name').notNull(),
  origin: enumColumn('origin', CYCLE_ORIGINS).notNull().default('calendar'),
  templateVersionId: idColumn('template_version_id').notNull(),
  periodFrom: localDateColumn('period_from').notNull(),
  periodTo: localDateColumn('period_to').notNull(),
  referenceDate: localDateColumn('reference_date').notNull(),
  schedule: jsonb('schedule').$type<StoredSchedule>().notNull(),
  timeZone: timeZoneColumn('time_zone').notNull(),
  eligibility: jsonb('eligibility').$type<StoredEligibility>().notNull(),
  state: enumColumn('state', CYCLE_STATES).notNull().default('draft'),
  populationHash: text('population_hash'),
  launchedAt: instantColumn('launched_at'),
  launchedBy: classified(text('launched_by'), 'directory'),
  cancelReason: text('cancel_reason'),
  /** A programme's cycle: the programme and the anchor month (`YYYY-MM`) it gathers. */
  programmeId: idColumn('programme_id'),
  anchorMonth: text('anchor_month'),
  updatedAt: instantColumn('updated_at').notNull(),
  version: integer('version').notNull().default(1),
}, (table, { reference }) => [
  reference(table.templateVersionId, performanceTemplateVersion),
  reference(table.programmeId, performanceReviewProgramme),
  unique('performance_cycle_anchor_month_unique').on(table.organizationId, table.programmeId, table.anchorMonth),
]);

export const performanceReview = tenantTable('performance_review', {
  cycleId: idColumn('cycle_id').notNull(),
  relationshipId: idColumn('relationship_id').notNull(),
  personId: idColumn('person_id').notNull(),
  legalEntityId: idColumn('legal_entity_id').notNull(),
  jobId: classified(idColumn('job_id'), 'employment'),
  unitId: classified(idColumn('unit_id'), 'employment'),
  establishmentId: classified(idColumn('establishment_id'), 'employment'),
  reviewingManagerRelationshipId: classified(idColumn('reviewing_manager_relationship_id'), 'employment'),
  reviewingManagerPersonId: classified(idColumn('reviewing_manager_person_id'), 'employment'),
  conclusionDeciders: classified(jsonb('conclusion_deciders').$type<Id[]>(), 'directory'),
  /** The competency profile resolved at launch, with expected levels. */
  profile: classified(jsonb('profile').$type<readonly FormCompetency[]>().notNull().default([]), 'performance'),
  /** What the eligibility rule matched. */
  eligibility: classified(jsonb('eligibility').$type<readonly string[]>().notNull().default([]), 'employment'),
  state: classified(enumColumn('state', REVIEW_STATES).notNull().default('collecting'), 'performance'),
  stateReason: classified(text('state_reason'), 'performance'),
  ratingOutcome: classified(enumColumn('rating_outcome', RATING_OUTCOMES), 'performance'),
  conclusionId: classified(idColumn('conclusion_id'), 'performance'),
  conclusionState: classified(enumColumn('conclusion_state', CONCLUSION_STATES).notNull().default('none'), 'performance'),
  resultVersionId: classified(idColumn('result_version_id'), 'performance'),
  acknowledgement: classified(enumColumn('acknowledgement', ACKNOWLEDGEMENTS), 'performance'),
  acknowledgementReply: classified(text('acknowledgement_reply'), 'performance'),
  acknowledgedAt: classified(instantColumn('acknowledged_at'), 'performance'),
  conversationHeldOn: classified(localDateColumn('conversation_held_on'), 'performance'),
  releasedAt: classified(instantColumn('released_at'), 'performance'),
  releasedBy: classified(text('released_by'), 'directory'),
  flags: classified(jsonb('flags').$type<readonly ReviewFlag[]>().notNull().default([]), 'performance'),
  /**
   * A programme's review: the programme, the template version pinned at enrolment, its own stage
   * dates, the anchor occurrence it was enrolled for and its date, and the day it opens. `null` on
   * a calendar cycle's review, which reads its cycle's.
   */
  programmeId: idColumn('programme_id'),
  templateVersionId: idColumn('template_version_id'),
  schedule: jsonb('schedule').$type<StoredSchedule>(),
  anchorKey: text('anchor_key'),
  anchorDate: classified(localDateColumn('anchor_date'), 'employment'),
  opensOn: localDateColumn('opens_on'),
  updatedAt: instantColumn('updated_at').notNull(),
  version: integer('version').notNull().default(1),
}, (table, { reference }) => [
  reference(table.cycleId, performanceCycle),
  reference(table.programmeId, performanceReviewProgramme),
  reference(table.templateVersionId, performanceTemplateVersion),
  unique('performance_review_anchor_unique').on(table.organizationId, table.programmeId, table.relationshipId, table.anchorKey),
  unique('performance_review_relationship_unique').on(table.organizationId, table.cycleId, table.relationshipId),
  index('performance_review_person_idx').on(table.organizationId, table.personId),
  index('performance_review_manager_idx').on(table.organizationId, table.reviewingManagerPersonId),
]);

/**
 * Tables of operation group `onboarding` of the `journeys` area, in the `huvela` schema (ADR 0013),
 * prefixed `journeys_`. Re-exported by the area's `schema.ts`.
 *
 * - `journeys_brief`: the First-day Brief of one onboarding Journey (class `directory`): arrival
 *   time and zone, place or link, whom to ask for, what to bring, the agenda and support channels,
 *   and when it was released to the newcomer.
 * - `journeys_check_in`: one Check-in of an onboarding Journey at a milestone: its state, the day
 *   it was held and the reason it was skipped (class `employment`), the manager's and the
 *   newcomer's notes and the skip note (class `performance`). No score.
 * - `journeys_attention_point`: a point raised at a Check-in (class `performance`): a topic of the
 *   Catalog `journeys.attention_topic`, a note, a follow-up day and its state.
 * - `journeys_trial_review`: the review before one trial term ends (class `employment`), keyed by
 *   the relationship and the term's end: the recommendation, the Approval Case, the outcome and the
 *   Movement it drafted, the escalation and the lapse.
 *
 * Every row carries the subject's Person, relationship and Legal Entity, written at the command, so
 * that the access module decides HR's reads in plain SQL. Briefs and Check-ins name their Journey
 * by id without a foreign key, so that the engine's erasure of a Journey never waits on them; the
 * Approval Case and the Movement are other modules' rows, referenced by id only.
 */
import { index, integer, text, unique } from 'drizzle-orm/pg-core';
import { classified, enumColumn, idColumn, instantColumn, localDateColumn, tenantTable } from '../../../db/schema/columns';
import { ATTENTION_STATES, CHECK_IN_STATES, SKIP_REASONS, TRIAL_OUTCOMES, TRIAL_REVIEW_STATES } from './domain/model';

export const journeysBrief = tenantTable('journeys_brief', {
  journeyId: idColumn('journey_id').notNull(),
  relationshipId: idColumn('relationship_id').notNull(),
  personId: idColumn('person_id').notNull(),
  legalEntityId: idColumn('legal_entity_id').notNull(),
  ...classified({
    arrivalTime: text('arrival_time'),
    timeZone: text('time_zone'),
    place: text('place'),
    link: text('link'),
    contactPersonId: idColumn('contact_person_id'),
    contactNote: text('contact_note'),
    whatToBring: text('what_to_bring'),
    agenda: text('agenda'),
    support: text('support'),
    savedAt: instantColumn('saved_at'),
    savedBy: text('saved_by'),
    releasedAt: instantColumn('released_at'),
    releasedBy: text('released_by'),
  }, 'directory'),
  version: integer('version').notNull().default(1),
}, table => [
  unique('journeys_brief_journey_unique').on(table.organizationId, table.journeyId),
]);

export const journeysCheckIn = tenantTable('journeys_check_in', {
  journeyId: idColumn('journey_id').notNull(),
  relationshipId: idColumn('relationship_id').notNull(),
  personId: idColumn('person_id').notNull(),
  legalEntityId: idColumn('legal_entity_id').notNull(),
  milestone: integer('milestone').notNull(),
  ...classified({
    state: enumColumn('state', CHECK_IN_STATES).notNull().default('scheduled'),
    heldOn: localDateColumn('held_on'),
    heldBy: text('held_by'),
  }, 'employment'),
  ...classified({
    managerNotes: text('manager_notes'),
    newcomerNotes: text('newcomer_notes'),
  }, 'performance'),
  ...classified({
    skipReason: enumColumn('skip_reason', SKIP_REASONS),
  }, 'employment'),
  ...classified({
    skipNote: text('skip_note'),
  }, 'performance'),
  ...classified({
    /** When the milestone's day was reached (the event climate's Series trigger on). */
    milestoneReachedAt: instantColumn('milestone_reached_at'),
  }, 'employment'),
  version: integer('version').notNull().default(1),
}, table => [
  unique('journeys_check_in_milestone_unique').on(table.organizationId, table.journeyId, table.milestone),
]);

export const journeysAttentionPoint = tenantTable('journeys_attention_point', {
  checkInId: idColumn('check_in_id').notNull(),
  ...classified({
    topic: text('topic').notNull(),
    note: text('note').notNull(),
    followUpOn: localDateColumn('follow_up_on'),
    state: enumColumn('state', ATTENTION_STATES).notNull().default('open'),
  }, 'performance'),
}, (table, { reference }) => [
  reference(table.checkInId, journeysCheckIn),
  index('journeys_attention_point_check_in_idx').on(table.organizationId, table.checkInId),
]);

export const journeysTrialReview = tenantTable('journeys_trial_review', {
  relationshipId: idColumn('relationship_id').notNull(),
  personId: idColumn('person_id').notNull(),
  legalEntityId: idColumn('legal_entity_id').notNull(),
  termEnd: localDateColumn('term_end').notNull(),
  ...classified({
    /** 1 for the first term, 2 for the term after an extension. */
    sequence: integer('sequence').notNull(),
    state: enumColumn('state', TRIAL_REVIEW_STATES).notNull().default('open'),
    recommendation: enumColumn('recommendation', TRIAL_OUTCOMES),
    extendTo: localDateColumn('extend_to'),
    recommendationNote: text('recommendation_note'),
    recommendedBy: text('recommended_by'),
    recommendedAt: instantColumn('recommended_at'),
    approvalCaseId: idColumn('approval_case_id'),
    outcome: enumColumn('outcome', TRIAL_OUTCOMES),
    decidedAt: instantColumn('decided_at'),
    /** The `contract_change` Movement drafted for `extend` or `keep`. */
    movementId: idColumn('movement_id'),
    escalatedAt: instantColumn('escalated_at'),
    lapsedAt: instantColumn('lapsed_at'),
  }, 'employment'),
  version: integer('version').notNull().default(1),
}, table => [
  unique('journeys_trial_review_term_unique').on(table.organizationId, table.relationshipId, table.termEnd),
  index('journeys_trial_review_state_idx').on(table.organizationId, table.state),
]);

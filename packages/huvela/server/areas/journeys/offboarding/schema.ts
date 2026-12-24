/**
 * Tables of operation group `offboarding` of the `journeys` area, in the `huvela` schema (ADR 0013),
 * prefixed `journeys_`. Re-exported by the area's `schema.ts`.
 *
 * - `journeys_offboarding_case`: one Offboarding Case (class `employment`): the relationship, who
 *   started it and how it ends (initiator, Modality, the Catalog reason and the notice regime), the
 *   state, whether it is disclosed and from when the team may be told, the termination Movement and
 *   the offboarding Journey, the request, the Communication's instant and the closing or
 *   withdrawal.
 * - `journeys_need_to_know`: who may see an undisclosed case, by Host User and Person, each
 *   addition audited; a removal is dated.
 * - `journeys_notice` (immutable): one revision of the Notice Record: the notifying party, the
 *   instant notice is given, the regime, the notice days and their source, the reduced-hours
 *   option, the last day worked, the termination date, the projected end, the pack's deadlines and
 *   warnings, and the pack release it was computed with.
 * - `journeys_communication` (immutable): the Communication: instant, author, mode, witnesses, the
 *   notice Document's version and the acknowledgement.
 * - `journeys_assessment`: the Dismissal Assessment computed for a Notice Record revision: its
 *   window, the findings of every protection source with HR's attestation of an `unknown`, and the
 *   strongest outcome. The evidence of a finding stays with its source.
 * - `journeys_handover_item`: one topic of the Work Hand-over with its successor and state.
 * - `journeys_exit_conversation`: the identified Exit Conversation, its notes and Departure Factors
 *   (class `employment`, read only with `huvela.exit_interviews.read`).
 * - `journeys_rehire_note` (class `disciplinary`): a dated "review advised" note on a Person, set
 *   by one HR holder and confirmed by another; never a "not eligible".
 *
 * Every row carries the subject's Person, relationship and Legal Entity, written at the command, so
 * that the access module decides reads in plain SQL. The relationship, the Person, the Movement,
 * the Journey and the Documents are referenced by id only.
 */
import { boolean, index, integer, jsonb, text, unique } from 'drizzle-orm/pg-core';
import { classified, enumColumn, idColumn, instantColumn, localDateColumn, tenantTable } from '../../../db/schema/columns';
import type { RelationshipKind } from '../../../kernel/people-port';
import type { TerminationInitiator, TerminationModality } from '../../people';
import {
  ACKNOWLEDGEMENTS, CASE_STATES, COMMUNICATION_MODES, EXIT_STATES, HANDOVER_STATES, NOTICE_SOURCES, NOTIFYING_PARTIES, REDUCED_HOURS_OPTIONS, REGIMES, REHIRE_CATEGORIES,
  REHIRE_STATES, type StoredFinding,
} from './domain/model';
import type { PlanDeadline, PlanWarning } from './domain/plan';

const anchors = () => ({
  personId: idColumn('person_id').notNull(),
  relationshipId: idColumn('relationship_id').notNull(),
  legalEntityId: idColumn('legal_entity_id').notNull(),
});

export const journeysOffboardingCase = tenantTable('journeys_offboarding_case', {
  ...anchors(),
  ...classified({
    kind: text('kind').$type<RelationshipKind>(),
    initiator: text('initiator').$type<TerminationInitiator>().notNull(),
    modality: text('modality').$type<TerminationModality>().notNull(),
    reasonCode: text('reason_code').notNull(),
    regime: enumColumn('regime', REGIMES).notNull(),
    state: enumColumn('state', CASE_STATES).notNull(),
    disclosed: boolean('disclosed').notNull(),
    /** The day the leaver agreed the team may be told; the announcement itself is a Task. */
    announceFrom: localDateColumn('announce_from'),
    proposedLastDay: localDateColumn('proposed_last_day'),
    justification: text('justification'),
    requestedAt: instantColumn('requested_at'),
    requestedBy: text('requested_by'),
    requestedByPersonId: idColumn('requested_by_person_id'),
    /** The latest Notice Record revision written, `0` before the plan. */
    noticeRevision: integer('notice_revision').notNull().default(0),
    movementId: idColumn('movement_id'),
    journeyId: idColumn('journey_id'),
    openedBy: text('opened_by'),
    submittedAt: instantColumn('submitted_at'),
    communicatedAt: instantColumn('communicated_at'),
    closedAt: instantColumn('closed_at'),
    closedBy: text('closed_by'),
    withdrawnAt: instantColumn('withdrawn_at'),
    withdrawReason: text('withdraw_reason'),
  }, 'employment'),
  version: integer('version').notNull().default(1),
}, table => [
  index('journeys_offboarding_case_relationship_idx').on(table.organizationId, table.relationshipId),
  index('journeys_offboarding_case_state_idx').on(table.organizationId, table.state),
]);

export const journeysNeedToKnow = tenantTable('journeys_need_to_know', {
  caseId: idColumn('case_id').notNull(),
  ...anchors(),
  ...classified({
    userId: text('user_id'),
    memberPersonId: idColumn('member_person_id'),
    addedBy: text('added_by'),
    addedAt: instantColumn('added_at').notNull(),
    removedAt: instantColumn('removed_at'),
  }, 'employment'),
}, (table, { reference }) => [
  reference(table.caseId, journeysOffboardingCase),
  index('journeys_need_to_know_case_idx').on(table.organizationId, table.caseId),
]);

export const journeysNotice = tenantTable('journeys_notice', {
  caseId: idColumn('case_id').notNull(),
  ...anchors(),
  revision: integer('revision').notNull(),
  ...classified({
    notifyingParty: enumColumn('notifying_party', NOTIFYING_PARTIES).notNull(),
    givenAt: instantColumn('given_at').notNull(),
    /** The day notice is given where the Legal Entity is: the plan counts from it. */
    givenOn: localDateColumn('given_on').notNull(),
    /** Whether `givenAt` is the Communication's instant, not a planned one. */
    communicated: boolean('communicated').notNull(),
    regime: enumColumn('regime', REGIMES).notNull(),
    baseDays: integer('base_days').notNull(),
    proportionalDays: integer('proportional_days').notNull(),
    source: enumColumn('source', NOTICE_SOURCES).notNull(),
    reducedHoursOption: enumColumn('reduced_hours_option', REDUCED_HOURS_OPTIONS),
    lastDayWorked: localDateColumn('last_day_worked').notNull(),
    terminationDate: localDateColumn('termination_date').notNull(),
    projectedEnd: localDateColumn('projected_end'),
    deadlines: jsonb('deadlines').$type<readonly PlanDeadline[]>().notNull().default([]),
    warnings: jsonb('warnings').$type<readonly PlanWarning[]>().notNull().default([]),
    /** The pack and release the plan was computed with (`generic` when no pack answers). */
    pack: text('pack').notNull(),
    packRelease: text('pack_release'),
    recordedBy: text('recorded_by'),
  }, 'employment'),
}, (table, { reference }) => [
  reference(table.caseId, journeysOffboardingCase),
  unique('journeys_notice_revision_unique').on(table.organizationId, table.caseId, table.revision),
]);

export const journeysCommunication = tenantTable('journeys_communication', {
  caseId: idColumn('case_id').notNull(),
  ...anchors(),
  ...classified({
    communicatedAt: instantColumn('communicated_at').notNull(),
    /** Who told the person, when it was someone in the Organization. */
    byPersonId: idColumn('by_person_id'),
    mode: enumColumn('mode', COMMUNICATION_MODES).notNull(),
    witnesses: jsonb('witnesses').$type<readonly string[]>().notNull().default([]),
    noticeDocumentVersionId: idColumn('notice_document_version_id'),
    acknowledgement: enumColumn('acknowledgement', ACKNOWLEDGEMENTS).notNull(),
    recordedBy: text('recorded_by'),
  }, 'employment'),
}, (table, { reference }) => [
  reference(table.caseId, journeysOffboardingCase),
  unique('journeys_communication_case_unique').on(table.organizationId, table.caseId),
]);

export const journeysAssessment = tenantTable('journeys_assessment', {
  caseId: idColumn('case_id').notNull(),
  ...anchors(),
  revision: integer('revision').notNull(),
  noticeRevision: integer('notice_revision').notNull(),
  ...classified({
    windowFrom: localDateColumn('window_from').notNull(),
    windowUntil: localDateColumn('window_until').notNull(),
    findings: jsonb('findings').$type<readonly StoredFinding[]>().notNull().default([]),
    outcome: text('outcome').notNull(),
    computedAt: instantColumn('computed_at').notNull(),
    computedBy: text('computed_by'),
  }, 'employment'),
  version: integer('version').notNull().default(1),
}, (table, { reference }) => [
  reference(table.caseId, journeysOffboardingCase),
  unique('journeys_assessment_revision_unique').on(table.organizationId, table.caseId, table.revision),
]);

export const journeysHandoverItem = tenantTable('journeys_handover_item', {
  caseId: idColumn('case_id').notNull(),
  ...anchors(),
  position: integer('position').notNull(),
  ...classified({
    topic: text('topic').notNull(),
    description: text('description'),
    successorPersonId: idColumn('successor_person_id'),
    state: enumColumn('state', HANDOVER_STATES).notNull(),
    dueOn: localDateColumn('due_on'),
    updatedBy: text('updated_by'),
  }, 'employment'),
  version: integer('version').notNull().default(1),
}, (table, { reference }) => [
  reference(table.caseId, journeysOffboardingCase),
  index('journeys_handover_item_case_idx').on(table.organizationId, table.caseId),
]);

export const journeysExitConversation = tenantTable('journeys_exit_conversation', {
  caseId: idColumn('case_id').notNull(),
  ...anchors(),
  ...classified({
    state: enumColumn('state', EXIT_STATES).notNull(),
    interviewerPersonId: idColumn('interviewer_person_id'),
    scheduledOn: localDateColumn('scheduled_on'),
    heldOn: localDateColumn('held_on'),
    notes: text('notes'),
    departureFactors: jsonb('departure_factors').$type<readonly string[]>().notNull().default([]),
    offeredBy: text('offered_by'),
    recordedBy: text('recorded_by'),
  }, 'employment'),
  version: integer('version').notNull().default(1),
}, (table, { reference }) => [
  reference(table.caseId, journeysOffboardingCase),
  unique('journeys_exit_conversation_case_unique').on(table.organizationId, table.caseId),
]);

export const journeysRehireNote = tenantTable('journeys_rehire_note', {
  caseId: idColumn('case_id').notNull(),
  ...anchors(),
  ...classified({
    category: enumColumn('category', REHIRE_CATEGORIES).notNull(),
    note: text('note').notNull(),
    state: enumColumn('state', REHIRE_STATES).notNull(),
    setBy: text('set_by').notNull(),
    setAt: instantColumn('set_at').notNull(),
    confirmedBy: text('confirmed_by'),
    confirmedAt: instantColumn('confirmed_at'),
    expiresOn: localDateColumn('expires_on').notNull(),
  }, 'disciplinary'),
  version: integer('version').notNull().default(1),
}, (table, { reference }) => [
  reference(table.caseId, journeysOffboardingCase),
  index('journeys_rehire_note_person_idx').on(table.organizationId, table.personId),
]);

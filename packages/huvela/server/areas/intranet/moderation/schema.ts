/**
 * Tables of operation group `moderation` of the `intranet` area, in the `huvela` schema (ADR 0013),
 * prefixed `intranet_`. Re-exported by the area's `schema.ts`.
 *
 * - `intranet_moderation_case`: one per reported or held target (a Publication or a comment),
 *   gathering its reports: its state, why it was hidden before any decision, the last outcome and
 *   its reason (shown in place and to the author), and the author's one appeal.
 * - `intranet_content_report`: one person's Content Report on a target, once, with a
 *   reason, a note and whether they agree to their identity reaching the ethics channel.
 * - `intranet_moderation_decision` (immutable): each decision, first or on appeal, with who took it.
 * - `intranet_ethics_handover`: that a case was handed to the ethics channel through governance's
 *   intake, with the referral's id and whether the reporter's identity went with it.
 * - `intranet_publishing_restriction`: a Publishing Restriction on one Person, in one Space or all:
 *   proposed until a second moderator confirms an all-Spaces one, active until it ends.
 * - `intranet_word_list_entry`: the Organization's word list, normalised, that holds a post or a
 *   comment for review before it appears.
 *
 * Targets, Spaces and Publications are this area's rows but stored as plain ids, so that a case
 * outlives what it judged; who reported, decided or was restricted is `intranet_activity`.
 */
import { boolean, index, integer, text, uniqueIndex } from 'drizzle-orm/pg-core';
import { classified, enumColumn, idColumn, instantColumn, localDateColumn, tenantTable } from '../../../db/schema/columns';
import { ATTACHMENT_MODERATION, CASE_STATES, HOLD_REASONS, MODERATION_TARGET_KINDS, OUTCOMES, REPORT_REASONS, RESTRICTION_REASONS, RESTRICTION_STATES, STAGES } from './domain/model';

export const intranetModerationAccess = tenantTable('intranet_moderation_access', {
  spaceId: idColumn('space_id').notNull(),
  purpose: enumColumn('purpose', ['reported_item', 'ethics', 'legal', 'orphaned']).notNull(),
  caseId: idColumn('case_id'),
  holdId: idColumn('hold_id'),
  ...classified({
    reason: text('reason').notNull(),
    reference: text('reference'),
    requestedBy: text('requested_by').notNull(),
    approvedBy: text('approved_by'),
    exportApprovedBy: text('export_approved_by'),
  }, 'intranet_activity'),
  windowFrom: localDateColumn('window_from'),
  windowTo: localDateColumn('window_to'),
  requestedAt: instantColumn('requested_at').notNull(),
  expiresAt: instantColumn('expires_at').notNull(),
  closedAt: instantColumn('closed_at'),
  ownersToldAt: instantColumn('owners_told_at'),
  deferNoticeUntil: instantColumn('defer_notice_until'),
  version: integer('version').notNull().default(1),
});

export const intranetModerationCase = tenantTable('intranet_moderation_case', {
  targetKind: enumColumn('target_kind', MODERATION_TARGET_KINDS).notNull(),
  targetId: idColumn('target_id').notNull(),
  publicationId: idColumn('publication_id').notNull(),
  spaceId: idColumn('space_id').notNull(),
  state: enumColumn('state', CASE_STATES).notNull().default('open'),
  /** Attachment visibility is independent of the case's stage and of immutable revision rows. */
  attachmentModeration: enumColumn('attachment_moderation', ATTACHMENT_MODERATION),
  /** Why the target was hidden before any decision; `null` while it was not. */
  heldBy: enumColumn('held_by', HOLD_REASONS),
  /** A report whose reason hides at once is decided first. */
  urgent: boolean('urgent').notNull().default(false),
  outcome: enumColumn('outcome', OUTCOMES),
  ...classified({
    outcomeReason: text('outcome_reason'),
    appealText: text('appeal_text'),
  }, 'intranet_activity'),
  openedAt: instantColumn('opened_at').notNull(),
  decidedAt: instantColumn('decided_at'),
  appealedAt: instantColumn('appealed_at'),
  closedAt: instantColumn('closed_at'),
  version: integer('version').notNull().default(1),
}, table => [
  uniqueIndex('intranet_moderation_case_target_unique').on(table.organizationId, table.targetKind, table.targetId),
  index('intranet_moderation_case_queue_index').on(table.organizationId, table.state, table.openedAt),
]);

export const intranetContentReport = tenantTable('intranet_content_report', {
  caseId: idColumn('case_id').notNull(),
  ...classified({
    reporterPersonId: idColumn('reporter_person_id').notNull(),
    reason: enumColumn('reason', REPORT_REASONS).notNull(),
    note: text('note'),
    /** The reporter agrees that their identity reaches the ethics channel with a hand-over. */
    shareWithEthics: boolean('share_with_ethics').notNull().default(false),
    reportedAt: instantColumn('reported_at').notNull(),
  }, 'intranet_activity'),
}, (table, { reference }) => [
  reference(table.caseId, intranetModerationCase),
  uniqueIndex('intranet_content_report_unique').on(table.organizationId, table.caseId, table.reporterPersonId),
]);

export const intranetModerationDecision = tenantTable('intranet_moderation_decision', {
  caseId: idColumn('case_id').notNull(),
  stage: enumColumn('stage', STAGES).notNull(),
  outcome: enumColumn('outcome', OUTCOMES).notNull(),
  ...classified({
    reason: text('reason'),
    decidedByUserId: text('decided_by_user_id').notNull(),
    decidedByPersonId: idColumn('decided_by_person_id'),
  }, 'intranet_activity'),
  decidedAt: instantColumn('decided_at').notNull(),
}, (table, { reference }) => [
  reference(table.caseId, intranetModerationCase),
  index('intranet_moderation_decision_case_index').on(table.organizationId, table.caseId),
]);

export const intranetEthicsHandover = tenantTable('intranet_ethics_handover', {
  caseId: idColumn('case_id').notNull(),
  /** The Ethics Referral governance answered; an opaque id of a higher range. */
  referralId: idColumn('referral_id').notNull(),
  ...classified({
    reporterShared: boolean('reporter_shared').notNull(),
    handedOverByUserId: text('handed_over_by_user_id').notNull(),
  }, 'intranet_activity'),
  handedOverAt: instantColumn('handed_over_at').notNull(),
}, (table, { reference }) => [
  reference(table.caseId, intranetModerationCase),
  uniqueIndex('intranet_ethics_handover_case_unique').on(table.organizationId, table.caseId),
]);

export const intranetPublishingRestriction = tenantTable('intranet_publishing_restriction', {
  ...classified({
    personId: idColumn('person_id').notNull(),
    reason: enumColumn('reason', RESTRICTION_REASONS).notNull(),
    note: text('note'),
    setByUserId: text('set_by_user_id').notNull(),
    setByPersonId: idColumn('set_by_person_id'),
    confirmedByUserId: text('confirmed_by_user_id'),
    endReason: text('end_reason'),
  }, 'intranet_activity'),
  /** The one Space it covers; `null`: every Space. */
  spaceId: idColumn('space_id'),
  /** The case it follows, if any. */
  caseId: idColumn('case_id'),
  state: enumColumn('state', RESTRICTION_STATES).notNull().default('active'),
  days: integer('days').notNull(),
  startsAt: instantColumn('starts_at').notNull(),
  endsAt: instantColumn('ends_at').notNull(),
  endedAt: instantColumn('ended_at'),
  version: integer('version').notNull().default(1),
}, table => [
  index('intranet_publishing_restriction_person_index').on(table.organizationId, table.personId, table.state),
]);

export const intranetWordListEntry = tenantTable('intranet_word_list_entry', {
  term: text('term').notNull(),
}, table => [
  uniqueIndex('intranet_word_list_entry_unique').on(table.organizationId, table.term),
]);

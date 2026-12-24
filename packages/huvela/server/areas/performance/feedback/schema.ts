/**
 * Tables of operation group `feedback` of the `performance` area, in
 * the `huvela` schema (ADR 0013), prefixed `performance_`. Re-exported by the area's `schema.ts`.
 *
 * - `performance_feedback`: one Feedback from an author Person to a recipient Person, with the
 *   recipient relationship it is about (required when the manager is included and the recipient has
 *   more than one relationship), an optional Competency version (its name frozen) and goal, the
 *   framework and the text in the framework's parts, the visibility, the state (`sent`,
 *   `withdrawn`, `redacted`), when the recipient first opened it (the edit lock) and whether they
 *   archived it. An answer to a Feedback Request names its invitation.
 * - `performance_feedback_request`: a Feedback Request: the asker, the subject Person (the asker,
 *   or a report of the asker as manager) and the relationship it is about, a prompt, the due date
 *   and whether it is still open.
 * - `performance_feedback_invitation`: one invitee of a request, `pending`, `answered`, `declined`
 *   (with a reason) or `expired`, and the Feedback that answered it.
 * - `performance_feedback_report`: a report of one Feedback by its recipient or a manager who sees
 *   it, the moderation item: open until a holder of `huvela.performance.moderate` decides
 *   `dismissed`, `redacted` or `withdrawn`.
 *
 * People, relationships, Legal Entities, Competencies and goals belong to other modules: no
 * foreign key to them. Content and states are `performance`; who wrote, received, asked or
 * reported is `directory`.
 */
import { index, integer, jsonb, text } from 'drizzle-orm/pg-core';
import { classified, enumColumn, idColumn, instantColumn, localDateColumn, tenantTable } from '../../../db/schema/columns';
import {
  ASKED_AS, FEEDBACK_FRAMEWORKS, FEEDBACK_STATES, FEEDBACK_VISIBILITIES, type FeedbackBody, INVITATION_STATES, MODERATION_OUTCOMES, REPORT_REASONS,
  REPORT_STATES, REQUEST_STATES,
} from './domain/visibility';

export const performanceFeedbackRequest = tenantTable('performance_feedback_request', {
  askerPersonId: classified(idColumn('asker_person_id').notNull(), 'directory'),
  subjectPersonId: classified(idColumn('subject_person_id').notNull(), 'directory'),
  /** The subject's relationship the request is about; `null` when the subject asked with several. */
  subjectRelationshipId: idColumn('subject_relationship_id'),
  legalEntityId: idColumn('legal_entity_id'),
  /** `self`: the subject asked; `manager`: the asker manages the subject. */
  askedAs: enumColumn('asked_as', ASKED_AS).notNull(),
  prompt: classified(text('prompt'), 'performance'),
  dueOn: localDateColumn('due_on').notNull(),
  state: classified(enumColumn('state', REQUEST_STATES).notNull().default('open'), 'performance'),
  version: integer('version').notNull().default(1),
}, table => [
  index('performance_feedback_request_asker_idx').on(table.organizationId, table.askerPersonId),
]);

export const performanceFeedbackInvitation = tenantTable('performance_feedback_invitation', {
  requestId: idColumn('request_id').notNull(),
  inviteePersonId: classified(idColumn('invitee_person_id').notNull(), 'directory'),
  state: classified(enumColumn('state', INVITATION_STATES).notNull().default('pending'), 'performance'),
  declineReason: classified(text('decline_reason'), 'performance'),
  feedbackId: idColumn('feedback_id'),
  decidedAt: instantColumn('decided_at'),
  version: integer('version').notNull().default(1),
}, (table, { reference }) => [
  reference(table.requestId, performanceFeedbackRequest),
  index('performance_feedback_invitation_invitee_idx').on(table.organizationId, table.inviteePersonId),
  index('performance_feedback_invitation_request_idx').on(table.organizationId, table.requestId),
]);

export const performanceFeedback = tenantTable('performance_feedback', {
  authorPersonId: classified(idColumn('author_person_id').notNull(), 'directory'),
  recipientPersonId: classified(idColumn('recipient_person_id').notNull(), 'directory'),
  recipientRelationshipId: idColumn('recipient_relationship_id'),
  legalEntityId: idColumn('legal_entity_id'),
  invitationId: idColumn('invitation_id'),
  competencyVersionId: idColumn('competency_version_id'),
  /** The Competency's name per locale when it was cited, so a later version does not reword it. */
  competencyName: classified(jsonb('competency_name').$type<Readonly<Record<string, string>>>(), 'performance'),
  goalId: idColumn('goal_id'),
  framework: classified(enumColumn('framework', FEEDBACK_FRAMEWORKS).notNull(), 'performance'),
  /** The framework's parts; `null` once a moderator redacted it or the disposal path removed it. */
  body: classified(jsonb('body').$type<FeedbackBody>(), 'performance'),
  visibility: classified(enumColumn('visibility', FEEDBACK_VISIBILITIES).notNull(), 'performance'),
  state: classified(enumColumn('state', FEEDBACK_STATES).notNull().default('sent'), 'performance'),
  sentAt: instantColumn('sent_at').notNull(),
  editedAt: instantColumn('edited_at'),
  firstOpenedAt: classified(instantColumn('first_opened_at'), 'performance'),
  archivedAt: classified(instantColumn('archived_at'), 'performance'),
  withdrawnAt: instantColumn('withdrawn_at'),
  redactedAt: instantColumn('redacted_at'),
  version: integer('version').notNull().default(1),
}, (table, { reference }) => [
  reference(table.invitationId, performanceFeedbackInvitation),
  index('performance_feedback_recipient_idx').on(table.organizationId, table.recipientPersonId),
  index('performance_feedback_author_idx').on(table.organizationId, table.authorPersonId),
]);

export const performanceFeedbackReport = tenantTable('performance_feedback_report', {
  feedbackId: idColumn('feedback_id').notNull(),
  reporterPersonId: classified(idColumn('reporter_person_id').notNull(), 'directory'),
  reason: classified(enumColumn('reason', REPORT_REASONS).notNull(), 'performance'),
  note: classified(text('note'), 'performance'),
  reportedAt: instantColumn('reported_at').notNull(),
  state: enumColumn('state', REPORT_STATES).notNull().default('open'),
  outcome: enumColumn('outcome', MODERATION_OUTCOMES),
  handledBy: classified(text('handled_by'), 'directory'),
  handledAt: instantColumn('handled_at'),
  version: integer('version').notNull().default(1),
}, (table, { reference }) => [
  reference(table.feedbackId, performanceFeedback, { onDelete: 'cascade' }),
  index('performance_feedback_report_feedback_idx').on(table.organizationId, table.feedbackId),
]);

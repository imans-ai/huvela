/**
 * Tables of operation group `requests` of the `services` area, in the `huvela` schema (ADR 0013),
 * prefixed `services_`. Re-exported by the area's `schema.ts`.
 *
 * - `services_request`: a Service Request (ADR 0091, ADR 0092, ADR 0093). Its Protocol Number; the
 *   Service and the version it pinned; the requester, the subject of an "about" request and the
 *   data subject (the subject when there is one, else the requester), each a Person with the
 *   relationship chosen; who opened it and from where (the Request Origin); the Desk; the state,
 *   the hold reason and the resolution code; the Data Class, `restricted`, whether the subject sees
 *   it and whether the manager sees its status, copied from the version and changed only by a
 *   transfer; the questionnaire admission and response of its answers, and the answers as given
 *   (for both lenses); the Approval Case. Keyed to the Person, never to a Host User.
 * - `services_request_draft`: a person's unsent form for a Service: no Protocol Number, invisible to
 *   Desks, expires after seven days.
 * - `services_message` (immutable): one entry of the stream, a Reply or an Internal Note, written by
 *   the requester, an agent or the system, with whoever recorded it on behalf. A correction is a new
 *   Message.
 * - `services_message_delivery` (immutable): that a Reply was given to the person, how and whether
 *   it reached them, recorded when it happened. A Reply in the app to a person who can sign in is
 *   delivered as it is posted.
 * - `services_request_event` (immutable): what happened to the request, in order: the truth the
 *   service levels are computed from.
 * - `services_service_routing`: a Desk Service's ordered routing rules.
 *
 * Message bodies and answers are classified by the Service's Data Class, which differs per request,
 * so their columns carry no fixed class: the entry point's two lenses decide who reads them, with
 * the access module deciding the Grant (ADR 0091). The questionnaire's, approvals' and people's rows
 * are kept as opaque ids.
 */
import { boolean, index, integer, jsonb, text, unique } from 'drizzle-orm/pg-core';
import { classified, enumColumn, idColumn, instantColumn, localDateColumn, tenantTable } from '../../../db/schema/columns';
import type { Id } from '../../../kernel/ids';
import { servicesDesk } from '../desk/schema';
import { MANAGER_SEES, SERVICE_DATA_CLASSES } from '../offer/domain/desk-service';
import { servicesDeskService, servicesServiceVersion } from '../offer/schema';
import {
  AUTHOR_KINDS, DELIVERY_METHODS, DELIVERY_OUTCOMES, EVENT_KINDS, HOLD_REASONS, MESSAGE_KINDS, REQUEST_ORIGINS, REQUEST_STATES, RESOLUTION_CODES,
} from './domain/lifecycle';
import type { RoutingCondition } from './domain/routing';

/** An answer as given: text, one option id, or several. */
export type StoredAnswer = string | readonly string[];
export const RATING_VALUES = ['satisfied', 'not_satisfied'] as const;
export const PRIORITIES = ['normal', 'urgent'] as const;

export const servicesRequest = tenantTable('services_request', {
  /** From the one `services.request` series of the Organization: `2026/000042`, no Desk or Service prefix. */
  protocol: text('protocol').notNull(),
  serviceId: idColumn('service_id').notNull(),
  serviceVersionId: idColumn('service_version_id').notNull(),
  /** Answers remain evidence of the original form after a transfer. */
  intakeVersionId: idColumn('intake_version_id'),
  ...classified({
    requesterPersonId: idColumn('requester_person_id').notNull(),
    requesterRelationshipId: idColumn('requester_relationship_id'),
    subjectPersonId: idColumn('subject_person_id'),
    subjectRelationshipId: idColumn('subject_relationship_id'),
    dataSubjectPersonId: idColumn('data_subject_person_id').notNull(),
    dataSubjectRelationshipId: idColumn('data_subject_relationship_id'),
    /** The Person who typed it for the requester (an agent, a manager); `null` when the requester did. */
    openedByPersonId: idColumn('opened_by_person_id'),
    /** The Desk Agent working on it (claimed, or assigned by a Desk Lead); `null` while unassigned. */
    assigneePersonId: idColumn('assignee_person_id'),
  }, 'employment'),
  openedByUserId: text('opened_by_user_id'),
  origin: enumColumn('origin', REQUEST_ORIGINS).notNull(),
  /** The Legal Entity of the data subject's relationship: where Grants reach it. */
  legalEntityId: idColumn('legal_entity_id').notNull(),
  deskId: idColumn('desk_id').notNull(),
  state: enumColumn('state', REQUEST_STATES).notNull().default('open'),
  holdReason: enumColumn('hold_reason', HOLD_REASONS),
  resolutionCode: enumColumn('resolution_code', RESOLUTION_CODES),
  /** The requester wrote while it was on hold, and no agent has acted since. */
  newMessage: boolean('new_message').notNull().default(false),
  /** An agent has posted a Reply: the requester reads "Being handled" rather than "Received". */
  answered: boolean('answered').notNull().default(false),
  /**
   * At submission nobody on the routed Desk could read it: a routing gap its
   * Desk Leads and the fallback Desk's leads see as metadata. Cleared when someone takes it.
   */
  uncovered: boolean('uncovered').notNull().default(false),
  dataClass: enumColumn('data_class', SERVICE_DATA_CLASSES).notNull(),
  restricted: boolean('restricted').notNull(),
  reportExcluded: boolean('report_excluded').notNull().default(false),
  retentionTracked: boolean('retention_tracked').notNull().default(false),
  subjectSees: boolean('subject_sees').notNull().default(true),
  managerSees: enumColumn('manager_sees', MANAGER_SEES).notNull().default('none'),
  admissionId: idColumn('admission_id'),
  responseId: idColumn('response_id'),
  answers: jsonb('answers').$type<Readonly<Record<string, StoredAnswer>>>().notNull().default({}),
  approvalCaseId: idColumn('approval_case_id'),
  submittedAt: instantColumn('submitted_at').notNull(),
  resolvedAt: instantColumn('resolved_at'),
  closedAt: instantColumn('closed_at'),
  reopenUntil: instantColumn('reopen_until'),
  reopenCount: integer('reopen_count').notNull().default(0),
  followUpOf: idColumn('follow_up_of'),
  mergedInto: idColumn('merged_into'),
  priority: enumColumn('priority', PRIORITIES).notNull().default('normal'),
  firstResponseDueOn: localDateColumn('first_response_due_on'),
  resolutionDueOn: localDateColumn('resolution_due_on'),
  pausedSince: instantColumn('paused_since'),
  cancelledAt: instantColumn('cancelled_at'),
  cancelReason: text('cancel_reason'),
  updatedAt: instantColumn('updated_at').notNull(),
  version: integer('version').notNull().default(1),
}, (table, { reference }) => [
  reference(table.serviceId, servicesDeskService),
  reference(table.serviceVersionId, servicesServiceVersion),
  reference(table.intakeVersionId, servicesServiceVersion),
  reference(table.deskId, servicesDesk),
  unique('services_request_protocol_unique').on(table.organizationId, table.protocol),
  index('services_request_requester_idx').on(table.organizationId, table.requesterPersonId, table.state),
  index('services_request_subject_idx').on(table.organizationId, table.subjectPersonId),
  index('services_request_desk_idx').on(table.organizationId, table.deskId, table.state),
  index('services_request_assignee_idx').on(table.organizationId, table.assigneePersonId, table.state),
  index('services_request_first_response_due_idx').on(table.organizationId, table.firstResponseDueOn),
  index('services_request_resolution_due_idx').on(table.organizationId, table.resolutionDueOn),
]);

export const servicesRequestDraft = tenantTable('services_request_draft', {
  serviceId: idColumn('service_id').notNull(),
  ...classified({
    personId: idColumn('person_id').notNull(),
    relationshipId: idColumn('relationship_id'),
  }, 'employment'),
  answers: jsonb('answers').$type<Readonly<Record<string, StoredAnswer>>>().notNull().default({}),
  expiresAt: instantColumn('expires_at').notNull(),
  updatedAt: instantColumn('updated_at').notNull(),
  version: integer('version').notNull().default(1),
}, (table, { reference }) => [
  reference(table.serviceId, servicesDeskService),
  unique('services_request_draft_person_unique').on(table.organizationId, table.personId, table.serviceId),
]);

export const servicesMessage = tenantTable('services_message', {
  requestId: idColumn('request_id').notNull(),
  kind: enumColumn('kind', MESSAGE_KINDS).notNull(),
  authorKind: enumColumn('author_kind', AUTHOR_KINDS).notNull(),
  ...classified({
    authorPersonId: idColumn('author_person_id'),
    onBehalfByPersonId: idColumn('on_behalf_by_person_id'),
  }, 'employment'),
  /** A Reply that asks the requester for something (the request then waits for them). */
  asks: boolean('asks').notNull().default(false),
  relatedRequestId: idColumn('related_request_id'),
  body: text('body').notNull(),
  postedAt: instantColumn('posted_at').notNull(),
}, (table, { reference }) => [
  reference(table.requestId, servicesRequest),
  index('services_message_request_idx').on(table.organizationId, table.requestId, table.postedAt),
]);

export const servicesMessageDelivery = tenantTable('services_message_delivery', {
  messageId: idColumn('message_id').notNull(),
  requestId: idColumn('request_id').notNull(),
  method: enumColumn('method', DELIVERY_METHODS).notNull(),
  outcome: enumColumn('outcome', DELIVERY_OUTCOMES).notNull(),
  recordedAt: instantColumn('recorded_at').notNull(),
  recordedByPersonId: classified(idColumn('recorded_by_person_id'), 'employment'),
}, (table, { reference }) => [
  reference(table.messageId, servicesMessage),
  reference(table.requestId, servicesRequest),
  index('services_message_delivery_request_idx').on(table.organizationId, table.requestId),
]);

export const servicesRequestEvent = tenantTable('services_request_event', {
  requestId: idColumn('request_id').notNull(),
  kind: enumColumn('kind', EVENT_KINDS).notNull(),
  actorPersonId: classified(idColumn('actor_person_id'), 'employment'),
  at: instantColumn('at').notNull(),
  fromState: enumColumn('from_state', REQUEST_STATES),
  toState: enumColumn('to_state', REQUEST_STATES).notNull(),
  messageId: idColumn('message_id'),
  holdReason: enumColumn('hold_reason', HOLD_REASONS),
  resolutionCode: enumColumn('resolution_code', RESOLUTION_CODES),
  detail: jsonb('detail').$type<Readonly<Record<string, string | number | boolean | null>>>().notNull().default({}),
}, (table, { reference }) => [
  reference(table.requestId, servicesRequest),
  index('services_request_event_request_idx').on(table.organizationId, table.requestId, table.at),
]);

export type RequestRow = typeof servicesRequest.$inferSelect;
export const servicesRating = tenantTable('services_rating', {
  requestId: idColumn('request_id').notNull(),
  cycle: integer('cycle').notNull(),
  value: enumColumn('value', RATING_VALUES).notNull(),
  comment: text('comment'),
}, (table, { reference }) => [
  reference(table.requestId, servicesRequest),
  unique('services_rating_cycle_unique').on(table.organizationId, table.requestId, table.cycle),
]);

export const servicesLevelSettings = tenantTable('services_level_settings', {
  enabled: boolean('enabled').notNull().default(true),
  reopenDays: integer('reopen_days').notNull().default(5),
  version: integer('version').notNull().default(1),
}, table => [unique('services_level_settings_org_unique').on(table.organizationId)]);

export const servicesDeskLevelSettings = tenantTable('services_desk_level_settings', {
  deskId: idColumn('desk_id').notNull(),
  legalEntityId: idColumn('legal_entity_id'),
  establishmentId: idColumn('establishment_id'),
  escalationPersonId: classified(idColumn('escalation_person_id'), 'employment'),
  escalationDays: integer('escalation_days'),
  version: integer('version').notNull().default(1),
}, (table, { reference }) => [
  reference(table.deskId, servicesDesk),
  unique('services_desk_level_settings_desk_unique').on(table.organizationId, table.deskId),
]);
export type MessageRow = typeof servicesMessage.$inferSelect;
export type DeliveryRow = typeof servicesMessageDelivery.$inferSelect;
export type EventRow = typeof servicesRequestEvent.$inferSelect;
export type DraftRow = typeof servicesRequestDraft.$inferSelect;

/** A routing rule as stored: its conditions, and the Desk by id (Desks are never deleted). */
export interface StoredRoutingRule {
  readonly when: RoutingCondition;
  readonly deskId: Id;
}

/**
 * `services_service_routing`: the ordered routing rules of one Desk Service,
 * applied at submission before its default Desk. Live settings, overwritten with audit; a request
 * keeps the Desk it was routed to. Nothing here is about a person.
 */
export const servicesServiceRouting = tenantTable('services_service_routing', {
  serviceId: idColumn('service_id').notNull(),
  rules: jsonb('rules').$type<readonly StoredRoutingRule[]>().notNull().default([]),
  version: integer('version').notNull().default(1),
}, (table, { reference }) => [
  reference(table.serviceId, servicesDeskService),
  unique('services_service_routing_service_unique').on(table.organizationId, table.serviceId),
]);

export type RoutingRow = typeof servicesServiceRouting.$inferSelect;

/** A delegated Document, either on the intake or on one Message. */
export const servicesRequestAttachment = tenantTable('services_request_attachment', {
  requestId: idColumn('request_id').notNull(),
  documentId: idColumn('document_id').notNull(),
  messageId: idColumn('message_id'),
  dataClass: enumColumn('data_class', SERVICE_DATA_CLASSES).notNull(),
}, (table, { reference }) => [
  reference(table.requestId, servicesRequest),
  reference(table.messageId, servicesMessage),
  unique('services_request_attachment_document_unique').on(table.organizationId, table.documentId),
  index('services_request_attachment_request_idx').on(table.organizationId, table.requestId),
]);

export const servicesIssuedLetter = tenantTable('services_issued_letter', {
  requestId: idColumn('request_id').notNull(),
  messageId: idColumn('message_id').notNull(),
  documentId: idColumn('document_id').notNull(),
  documentVersionId: idColumn('document_version_id').notNull(),
  number: text('number').notNull(),
}, (table, { reference }) => [
  reference(table.requestId, servicesRequest),
  reference(table.messageId, servicesMessage),
  unique('services_issued_letter_number_unique').on(table.organizationId, table.number),
  index('services_issued_letter_request_idx').on(table.organizationId, table.requestId),
]);

export const servicesLetterIssuer = tenantTable('services_letter_issuer', {
  legalEntityId: idColumn('legal_entity_id').notNull(),
  locale: text('locale').$type<'pt-br' | 'en' | 'es'>().notNull(),
  name: classified(text('name').notNull(), 'employment'),
  title: classified(text('title').notNull(), 'employment'),
  version: integer('version').notNull().default(1),
}, table => [unique('services_letter_issuer_entity_unique').on(table.organizationId, table.legalEntityId)]);

export const servicesOpinionRequest = tenantTable('services_opinion_request', {
  requestId: idColumn('request_id').notNull(),
  taskId: idColumn('task_id').notNull(),
  askedPersonId: classified(idColumn('asked_person_id').notNull(), 'employment'),
  answeredAt: instantColumn('answered_at'),
}, (table, { reference }) => [
  reference(table.requestId, servicesRequest),
  unique('services_opinion_request_task_unique').on(table.organizationId, table.taskId),
  index('services_opinion_request_request_idx').on(table.organizationId, table.requestId),
]);

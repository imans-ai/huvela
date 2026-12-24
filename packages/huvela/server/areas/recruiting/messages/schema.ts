/**
 * Tables of operation group `messages` of the `recruiting` area, in the `huvela` schema (ADR 0013),
 * prefixed `recruiting_`. Re-exported by the area's `schema.ts`.
 *
 * - `recruiting_message_template` and its immutable versions: a kind, a name and, per version, a
 *   locale, a subject and a body over the closed merge fields.
 * - `recruiting_message`: a message to a candidate about one Candidacy, prepared from a template
 *   version or written freely, sent by the recruiter from their own channel and recorded here as
 *   sent (a staff assertion), until the Host can send mail. Its text as sent is personal data under
 *   the selection record (`recruitment`). The Candidacy is referenced by id: the candidacies group
 *   sits above this one.
 */
import { boolean, index, integer, text } from 'drizzle-orm/pg-core';
import { classified, enumColumn, idColumn, instantColumn, tenantTable } from '../../../db/schema/columns';
import { MESSAGE_CHANNELS, MESSAGE_KINDS, MESSAGE_STATES, type MessageLocale } from './domain/render';

export const recruitingMessageTemplate = tenantTable('recruiting_message_template', {
  kind: enumColumn('kind', MESSAGE_KINDS).notNull(),
  name: text('name').notNull(),
  active: boolean('active').notNull().default(true),
  /** The number of the newest version. */
  latest: integer('latest').notNull().default(1),
  version: integer('version').notNull().default(1),
});

export const recruitingMessageTemplateVersion = tenantTable('recruiting_message_template_version', {
  templateId: idColumn('template_id').notNull(),
  number: integer('number').notNull(),
  /** A locale of `MESSAGE_LOCALES` (`pt-br`), checked by the entry point. */
  locale: text('locale').$type<MessageLocale>().notNull(),
  subject: text('subject').notNull(),
  body: text('body').notNull(),
  createdBy: text('created_by').notNull(),
}, (table, { reference }) => [
  reference(table.templateId, recruitingMessageTemplate),
  index('recruiting_message_template_version_template_idx').on(table.organizationId, table.templateId),
]);

export const recruitingMessage = tenantTable('recruiting_message', {
  candidacyId: idColumn('candidacy_id').notNull(),
  personId: classified(idColumn('person_id').notNull(), 'recruitment'),
  legalEntityId: idColumn('legal_entity_id').notNull(),
  kind: enumColumn('kind', MESSAGE_KINDS).notNull(),
  templateVersionId: idColumn('template_version_id'),
  ...classified({
    subject: text('subject').notNull(),
    body: text('body').notNull(),
  }, 'recruitment'),
  channel: enumColumn('channel', MESSAGE_CHANNELS).notNull(),
  state: enumColumn('state', MESSAGE_STATES).notNull().default('draft'),
  expectsReply: boolean('expects_reply').notNull().default(false),
  preparedBy: text('prepared_by').notNull(),
  sentAt: instantColumn('sent_at'),
  recordedBy: text('recorded_by'),
  /** A Document proving what was sent (a saved e-mail, a photographed letter). */
  evidenceDocumentId: idColumn('evidence_document_id'),
  version: integer('version').notNull().default(1),
}, (table, { reference }) => [
  reference(table.templateVersionId, recruitingMessageTemplateVersion),
  index('recruiting_message_candidacy_idx').on(table.organizationId, table.candidacyId),
  index('recruiting_message_person_idx').on(table.organizationId, table.personId),
]);

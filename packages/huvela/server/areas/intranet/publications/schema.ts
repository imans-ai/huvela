/**
 * Tables of operation group `publications` of the `intranet` area, in the `huvela` schema (ADR
 * 0013), prefixed `intranet_`. Re-exported by the area's `schema.ts`.
 *
 * - `intranet_issuer`: in whose name announcements speak: the Organization, a Legal Entity, an
 *   Establishment or a unit, with the setting that sends all of its announcements to review, ended
 *   rather than deleted.
 * - `intranet_publication`: the envelope (ADR 0141): its Space (never moved), kind, author, Issuer,
 *   lifecycle, moderation state, schedule, publication and expiry instants, pin, comment policy,
 *   and three pointers: the current version (what the editor shows), the version an approval bound
 *   and the version readers get. The category, priority and Audience of the version readers get are
 *   copied here, so that reads decide in SQL.
 * - `intranet_publication_version` (immutable): one version of an announcement's content (category,
 *   priority, Audience version, authoritative language, change kind and note). A save that changes
 *   the content adds a version; approval binds one.
 * - `intranet_publication_variant` (immutable): one language variant of a version: title, body as
 *   the App Shell's sanitized HTML, and its plain text for excerpts and search.
 *
 * - `intranet_attachment` (immutable): an image or a PDF of one version of a
 *   Publication, or of one comment, in its order: the Document holding the file and its renditions,
 *   what kind of attachment it is, its size and pixels, and its alternative text. A version's
 *   attachments are part of its content: a save that keeps one copies the row to the new version.
 *
 * - `intranet_post`: the body of a Post: when its author deleted it (hidden, restorable for 30
 *   days, then purged) and when its text was removed at the author's request.
 * - `intranet_posting_rule`: who posts in a Space other than the Company Space: its members (the
 *   Mural, marked once per Organization) or only its owners (every other Rule-bound Space, which
 *   has no row). Huvela has no setting that changes it.
 *
 * The Space is this area's; the Legal Entity, Establishment, unit and Audience version are other
 * modules' rows, stored as opaque ids and checked through their entry points. Text people publish
 * and the author are `internal_content`: read through the intranet's visibility rule, never by
 * Grant.
 */
import { sql } from 'drizzle-orm';
import { boolean, index, integer, text, unique, uniqueIndex } from 'drizzle-orm/pg-core';
import { classified, enumColumn, idColumn, instantColumn, tenantTable } from '../../../db/schema/columns';
import { intranetSpace } from '../spaces/schema';
import { ATTACHMENT_KINDS } from './domain/attachments';
import { CHANGE_KINDS, COMMENT_POLICIES, ISSUER_KINDS, LIFECYCLES, MODERATION_STATES, POSTING_RULES, PRIORITIES, PUBLICATION_KINDS } from './domain/model';

export const intranetIssuer = tenantTable('intranet_issuer', {
  kind: enumColumn('kind', ISSUER_KINDS).notNull(),
  /** The Legal Entity, Establishment or unit; `null` for the Organization. */
  referenceId: idColumn('reference_id'),
  /** The Legal Entity of a Legal Entity or Establishment Issuer: its default Audience and its reviewers' scope. */
  legalEntityId: idColumn('legal_entity_id'),
  name: text('name').notNull(),
  /** Every announcement of this Issuer passes review, not only the important ones. */
  reviewAll: boolean('review_all').notNull().default(false),
  endedAt: instantColumn('ended_at'),
  version: integer('version').notNull().default(1),
});

export const intranetPublication = tenantTable('intranet_publication', {
  boardEmployer: boolean('board_employer').notNull().default(false),
  spaceId: idColumn('space_id').notNull(),
  kind: enumColumn('kind', PUBLICATION_KINDS).notNull(),
  ...classified({
    /** The acting Person; `null` for a Host User linked to no Person, and after an erasure. */
    authorPersonId: idColumn('author_person_id'),
  }, 'internal_content'),
  issuerId: idColumn('issuer_id'),
  lifecycle: enumColumn('lifecycle', LIFECYCLES).notNull().default('draft'),
  moderationState: enumColumn('moderation_state', MODERATION_STATES).notNull().default('clear'),
  currentVersionId: idColumn('current_version_id'),
  /** The version an approval bound; `null` while none did. */
  approvedVersionId: idColumn('approved_version_id'),
  /** The version readers get; `null` until it first publishes. */
  publishedVersionId: idColumn('published_version_id'),
  approvalCaseId: idColumn('approval_case_id'),
  /** Of the version readers get (or, before it publishes, the current one). */
  category: text('category').notNull(),
  priority: enumColumn('priority', PRIORITIES).notNull().default('normal'),
  audienceVersionId: idColumn('audience_version_id'),
  scheduledAt: instantColumn('scheduled_at'),
  publishedAt: instantColumn('published_at'),
  expiresAt: instantColumn('expires_at'),
  pinnedUntil: instantColumn('pinned_until'),
  commentPolicy: enumColumn('comment_policy', COMMENT_POLICIES).notNull().default('closed'),
  withdrawnAt: instantColumn('withdrawn_at'),
  withdrawnReason: text('withdrawn_reason'),
  version: integer('version').notNull().default(1),
}, (table, { reference }) => [
  reference(table.spaceId, intranetSpace),
  reference(table.issuerId, intranetIssuer),
  index('intranet_publication_feed_index').on(table.organizationId, table.lifecycle, table.publishedAt),
]);

export const intranetPublicationVersion = tenantTable('intranet_publication_version', {
  publicationId: idColumn('publication_id').notNull(),
  number: integer('number').notNull(),
  changeKind: enumColumn('change_kind', CHANGE_KINDS).notNull().default('material'),
  changeNote: text('change_note'),
  authoritativeLocale: text('authoritative_locale').notNull(),
  showsChildren: boolean('shows_children').notNull().default(false),
  imageAuthorized: boolean('image_authorized').notNull().default(false),
  ...classified({
    imageAuthorizationReference: text('image_authorization_reference'),
    imageAuthorizationDocumentId: idColumn('image_authorization_document_id'),
  }, 'internal_content'),
  category: text('category').notNull(),
  priority: enumColumn('priority', PRIORITIES).notNull(),
  audienceVersionId: idColumn('audience_version_id'),
}, (table, { reference }) => [
  reference(table.publicationId, intranetPublication),
  unique('intranet_publication_version_number_unique').on(table.organizationId, table.publicationId, table.number),
]);

export const intranetPublicationVariant = tenantTable('intranet_publication_variant', {
  versionId: idColumn('version_id').notNull(),
  publicationId: idColumn('publication_id').notNull(),
  locale: text('locale').notNull(),
  ...classified({
    title: text('title').notNull(),
    bodyHtml: text('body_html').notNull(),
    bodyText: text('body_text').notNull(),
  }, 'internal_content'),
}, (table, { reference }) => [
  reference(table.versionId, intranetPublicationVersion),
  unique('intranet_publication_variant_locale_unique').on(table.organizationId, table.versionId, table.locale),
]);

export const intranetAttachment = tenantTable('intranet_attachment', {
  publicationId: idColumn('publication_id').notNull(),
  /** The version of a Publication it belongs to; `null` for a comment's. */
  versionId: idColumn('version_id'),
  /** The comment it belongs to (the interactions group's row, an opaque id); `null` for a version's. */
  commentId: idColumn('comment_id'),
  /** The Document (`documents` kernel) holding the file and its renditions, attached to the Publication or the comment. */
  documentId: idColumn('document_id').notNull(),
  documentVersionId: idColumn('document_version_id').notNull(),
  kind: enumColumn('kind', ATTACHMENT_KINDS).notNull(),
  mediaType: text('media_type').notNull(),
  sizeBytes: integer('size_bytes').notNull(),
  width: integer('width'),
  height: integer('height'),
  ...classified({
    fileName: text('file_name').notNull(),
    /** What an image shows, for readers who cannot see it. */
    altText: text('alt_text'),
  }, 'internal_content'),
  position: integer('position').notNull(),
}, (table, { reference }) => [
  reference(table.publicationId, intranetPublication),
  reference(table.versionId, intranetPublicationVersion),
  index('intranet_attachment_version_index').on(table.organizationId, table.versionId),
  index('intranet_attachment_comment_index').on(table.organizationId, table.commentId),
  index('intranet_attachment_publication_index').on(table.organizationId, table.publicationId),
]);

export const intranetPost = tenantTable('intranet_post', {
  publicationId: idColumn('publication_id').notNull(),
  /** Its author deleted it: hidden from everyone but them, restorable until it is purged. */
  deletedAt: instantColumn('deleted_at'),
  /** Its text was removed at the author's request while replies keep its place. */
  erasedAt: instantColumn('erased_at'),
}, (table, { reference }) => [
  reference(table.publicationId, intranetPublication),
  uniqueIndex('intranet_post_publication_unique').on(table.organizationId, table.publicationId),
]);

export const intranetPostingRule = tenantTable('intranet_posting_rule', {
  spaceId: idColumn('space_id').notNull(),
  /** The Organization's Mural: one per Organization. */
  mural: boolean('mural').notNull().default(false),
  posting: enumColumn('posting', POSTING_RULES).notNull().default('members'),
}, (table, { reference }) => [
  reference(table.spaceId, intranetSpace),
  uniqueIndex('intranet_posting_rule_space_unique').on(table.organizationId, table.spaceId),
  uniqueIndex('intranet_posting_rule_mural_unique').on(table.organizationId).where(sql`${sql.identifier('mural')}`),
]);

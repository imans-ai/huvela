/**
 * Tables of operation group `interactions` of the `intranet` area, in the `huvela` schema (ADR
 * 0013), prefixed `intranet_`. Re-exported by the area's `schema.ts`.
 *
 * - `intranet_comment`: a comment on a Publication, or a reply to one (one level), with its
 *   moderation state, the revision shown, and when its author deleted it or its text was removed at
 *   the author's request.
 * - `intranet_comment_revision` (immutable): one revision of a comment's text, as the App Shell's
 *   sanitized HTML and its plain text. Revisions are shown to the author and to moderators.
 * - `intranet_mention`: a Person a post or comment names, rendered as a chip only for people who
 *   can see the content.
 * - `intranet_reaction`: one of the four reactions, one per person per target.
 * - `intranet_guidelines_version` (immutable): a version of the Community Guidelines; the built-in
 *   first version's text is the shipped one, in the three languages.
 * - `intranet_guidelines_confirmation`: that a person confirmed a version before taking part.
 *
 * Text people publish and who wrote it are `internal_content`; who reacted, whom a post mentions
 * and who confirmed the guidelines are `intranet_activity`, held by no Access Profile.
 */
import { index, integer, text, uniqueIndex } from 'drizzle-orm/pg-core';
import { classified, enumColumn, idColumn, instantColumn, tenantTable } from '../../../db/schema/columns';
import { intranetPublication } from '../publications/schema';
import { COMMENT_MODERATION_STATES, REACTIONS, TARGET_KINDS } from './domain/model';

export const intranetComment = tenantTable('intranet_comment', {
  publicationId: idColumn('publication_id').notNull(),
  /** The top-level comment this one replies to; `null` for a top-level comment. */
  parentId: idColumn('parent_id'),
  ...classified({
    /** `null` after an erasure detached it. */
    authorPersonId: idColumn('author_person_id'),
  }, 'internal_content'),
  moderationState: enumColumn('moderation_state', COMMENT_MODERATION_STATES).notNull().default('clear'),
  currentRevisionId: idColumn('current_revision_id'),
  revisions: integer('revisions').notNull().default(1),
  postedAt: instantColumn('posted_at').notNull(),
  deletedAt: instantColumn('deleted_at'),
  erasedAt: instantColumn('erased_at'),
  version: integer('version').notNull().default(1),
}, (table, { reference }) => [
  reference(table.publicationId, intranetPublication),
  index('intranet_comment_publication_index').on(table.organizationId, table.publicationId, table.postedAt),
  index('intranet_comment_author_index').on(table.organizationId, table.authorPersonId, table.postedAt),
]);

export const intranetCommentRevision = tenantTable('intranet_comment_revision', {
  commentId: idColumn('comment_id').notNull(),
  number: integer('number').notNull(),
  ...classified({
    bodyHtml: text('body_html').notNull(),
    bodyText: text('body_text').notNull(),
  }, 'internal_content'),
}, (table, { reference }) => [
  reference(table.commentId, intranetComment),
  uniqueIndex('intranet_comment_revision_unique').on(table.organizationId, table.commentId, table.number),
]);

export const intranetMention = tenantTable('intranet_mention', {
  publicationId: idColumn('publication_id').notNull(),
  /** The comment that names the person; `null` when the post does. */
  commentId: idColumn('comment_id'),
  ...classified({
    personId: idColumn('person_id').notNull(),
  }, 'intranet_activity'),
}, (table, { reference }) => [
  reference(table.publicationId, intranetPublication),
  index('intranet_mention_publication_index').on(table.organizationId, table.publicationId),
]);

export const intranetReaction = tenantTable('intranet_reaction', {
  targetKind: enumColumn('target_kind', TARGET_KINDS).notNull(),
  targetId: idColumn('target_id').notNull(),
  /** The Publication the target belongs to, for counts in one query. */
  publicationId: idColumn('publication_id').notNull(),
  ...classified({
    personId: idColumn('person_id').notNull(),
    code: enumColumn('code', REACTIONS).notNull(),
  }, 'intranet_activity'),
}, (table, { reference }) => [
  reference(table.publicationId, intranetPublication),
  uniqueIndex('intranet_reaction_unique').on(table.organizationId, table.targetKind, table.targetId, table.personId),
  index('intranet_reaction_publication_index').on(table.organizationId, table.publicationId),
]);

export const intranetGuidelinesVersion = tenantTable('intranet_guidelines_version', {
  number: integer('number').notNull(),
  /** The Organization's own text; `null` for the shipped text of the built-in version. */
  bodyHtml: text('body_html'),
  publishedAt: instantColumn('published_at').notNull(),
}, table => [
  uniqueIndex('intranet_guidelines_version_unique').on(table.organizationId, table.number),
]);

export const intranetGuidelinesConfirmation = tenantTable('intranet_guidelines_confirmation', {
  ...classified({
    personId: idColumn('person_id').notNull(),
    confirmedAt: instantColumn('confirmed_at').notNull(),
  }, 'intranet_activity'),
  number: integer('number').notNull(),
}, table => [
  uniqueIndex('intranet_guidelines_confirmation_unique').on(table.organizationId, table.personId, table.number),
]);
export { intranetPoll, intranetPollVote } from './poll-schema';

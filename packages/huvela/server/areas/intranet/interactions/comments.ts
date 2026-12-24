/**
 * Comments: one level of replies, on a Publication whose comment policy is open, by a person who
 * can see it, holds `huvela.intranet.post`, confirmed the Community Guidelines, is under no
 * Publishing Restriction there and is inside the rate limit.
 *
 * - `comment(ctx, { publicationId, parentId?, bodyHtml, mentions?, attachments? })`: the text is
 *   the App Shell's sanitized HTML, with up to four images or PDF files, fixed once posted. A text
 *   the word list holds waits for a moderator and tells nobody; otherwise the author of the comment
 *   replied to is told (`intranet.reply`), the author of the post gets one batched row per
 *   Publication (`intranet.comments_on_my_post`), and mentioned people who can see it are told.
 * - `editComment(ctx, { id, bodyHtml, mentions? })`: a new revision, shown "edited"; revisions are
 *   kept for the author and moderators.
 * - `thread(ctx, { publicationId })`: every comment with its replies as the viewer sees them: the
 *   text when visible (or, to its author and moderators, when held or hidden, flagged), otherwise a
 *   tombstone ("deleted by the author", "removed at the author's request", "removed" with the
 *   reason in place), with reaction counts, the viewer's own reaction and the mentions.
 * - Own deletion: hidden at once, restorable for 30 days, then purged by its item clock, unless a
 *   moderation case holds it.
 */
import { imansRichTextToPlainText, imansSanitizeRichText } from '@imans/shell/app/utils/richText';
import { and, asc, eq, inArray, isNull, sql } from 'drizzle-orm';
import { linkedPersonOf } from '../../../kernel/access';
import { recordAuditEvent } from '../../../kernel/audit';
import { type CommandContext, type OperationContext, defineCommand, defineQuery } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import { emit } from '../../../kernel/notifications';
import { declarations, trackItem } from '../../../kernel/privacy';
import { Duration } from '../../../kernel/quantities';
import { Instant } from '../../../kernel/time';
import { excerptOf } from '../publications/domain/model';
import {
  type AttachmentInput, type AttachmentView, attachmentLegalEntity, attachmentViews, attachmentsOf, planAttachments, writeAttachments,
} from '../publications/attachments';
import { noPermission } from '../publications/errors';
import { INTRANET_POST, INTRANET_VIEW, intranetToday, publicationKind } from '../publications/kinds';
import { type PersonLabel, personLabels } from '../publications/names';
import { type PublicationRow, type Subject, canSee, readerOf, subjectOf } from '../publications/visibility';
import { findSpace } from '../spaces/spaces';
import { type AuthorCaseView, authorCases, hasCase, holdForReview, removalReasons } from '../moderation/cases';
import { wordListHolds } from '../moderation/words';
import { COMMENT_MAX, OWN_DELETION_DAYS, type ShownState, shownState } from './domain/model';
import { notAllowed, notFound, refuse } from './errors';
import { type GuidelinesView, confirmedGuidelines, currentGuidelines, requireParticipation } from './guidelines';
import { SOCIAL_ACTIVITY, SOCIAL_RETENTION, commentKind } from './kinds';
import { type MentionView, cleanMentions, mentionsOf, writeMentions } from './mentions';
import { type ReactionSummary, emptySummary, reactionSummaries } from './reactions';
import { intranetComment, intranetCommentRevision } from './schema';
import { commentClock, commentsOnMyPostType, replyType } from './signals';
import { type CommentRow, findComment, findPublicationRow, postOf, resolveTarget } from './targets';

const clockDeclared = (): boolean => declarations().some(entry => entry.declaration.activity === SOCIAL_ACTIVITY);

/** Sanitizes a comment's text; refused empty or too long. */
export function cleanBody(bodyHtml: string, max: number, field = 'bodyHtml'): { html: string; text: string } {
  const html = imansSanitizeRichText(bodyHtml ?? '');
  const text = imansRichTextToPlainText(html).trim();
  if (text.length === 0) throw refuse('invalid_input', 'body_required', [field]);
  if (text.length > max) throw refuse('invalid_input', 'body_too_long', [field], { max });
  return { html, text };
}

async function addRevision(ctx: CommandContext, comment: Pick<CommentRow, 'id'>, number: number, body: { html: string; text: string }) {
  const [revision] = await ctx.tx.insert(intranetCommentRevision).values({
    organizationId: ctx.organization.id,
    commentId: comment.id,
    number,
    bodyHtml: body.html,
    bodyText: body.text,
  }).returning();
  return revision!;
}

export interface CommentInput {
  readonly publicationId: Id;
  /** The top-level comment this one replies to. */
  readonly parentId?: Id | null;
  readonly bodyHtml: string;
  readonly mentions?: readonly Id[] | null;
  /** Its images and PDF files, in order: at most four, fixed once posted. */
  readonly attachments?: readonly AttachmentInput[] | null;
}

/** Whether a Publication takes comments from this viewer now, and why not. */
async function commentBlock(ctx: OperationContext, publication: PublicationRow, subject: Subject): Promise<'comments_closed' | 'post_deleted' | null> {
  if (publication.commentPolicy !== 'open') return 'comments_closed';
  if (publication.kind === 'post') {
    const post = await postOf(ctx, publication.id);
    if (post && (post.deletedAt !== null || post.erasedAt !== null)) return 'post_deleted';
  }
  if (publication.moderationState !== 'clear' && !subject.moderator) return 'comments_closed';
  return null;
}

/** Writes a comment under the author's own authority, with its audit event and notices; the command and the demo come here. */
export async function writeComment(ctx: CommandContext, input: CommentInput): Promise<{ row: CommentRow; held: boolean }> {
  if (!ctx.can(INTRANET_POST)) throw noPermission(INTRANET_POST);
  const subject = await readerOf(ctx);
  const personId = subject.personId;
  if (personId === null) throw notAllowed('no_person');
  const publication = await findPublicationRow(ctx, input.publicationId, { lock: true });
  const space = await findSpace(ctx, publication.spaceId);
  if (!(await canSee(ctx, subject, publication, { official: true, space })).visible) throw notFound('publication');
  if (space.kind === 'community') {
    const { communityRoles, membershipOf } = await import('../spaces/membership');
    if (space.state !== 'active' || (await membershipOf(ctx, space.id, personId))?.state !== 'member' || !(await communityRoles(ctx, space)).some(role => role.role === 'owner')) throw refuse('no_access', 'community_not_writable');
  }
  const block = await commentBlock(ctx, publication, subject);
  if (block) throw refuse('domain_rule_violated', block);
  let parent: CommentRow | null = null;
  if (input.parentId) {
    parent = await findComment(ctx, input.parentId);
    if (parent.publicationId !== publication.id) throw refuse('invalid_input', 'parent_elsewhere', ['parentId']);
    if (parent.parentId !== null) throw refuse('invalid_input', 'one_level_of_replies', ['parentId']);
  }
  await requireParticipation(ctx, { personId, spaceId: space.id, kind: 'comment' });
  const body = cleanBody(input.bodyHtml, COMMENT_MAX);
  const mentions = cleanMentions(input.mentions);
  const plan = planAttachments({ inputs: input.attachments, current: [], owner: 'comment' });
  if (space.kind === 'community' && plan.items.length > 0) throw refuse('domain_rule_violated', 'attachments_not_in_communities', ['attachments']);
  const held = await wordListHolds(ctx, body.text);
  const now = ctx.clock.now();
  const [created] = await ctx.tx.insert(intranetComment).values({
    organizationId: ctx.organization.id,
    publicationId: publication.id,
    parentId: parent?.id ?? null,
    authorPersonId: personId,
    moderationState: held ? 'held' : 'clear',
    postedAt: now,
  }).returning();
  const revision = await addRevision(ctx, created!, 1, body);
  const [row] = await ctx.tx.update(intranetComment).set({ currentRevisionId: revision.id })
    .where(eq(intranetComment.id, created!.id)).returning();
  const attached = await writeAttachments(ctx, {
    plan,
    publicationId: publication.id,
    commentId: row!.id,
    subject: { kind: commentKind, id: row!.id },
    legalEntityId: () => attachmentLegalEntity(ctx, { personId }),
    retentionRule: SOCIAL_RETENTION,
  });
  await recordAuditEvent(ctx, {
    action: held ? 'intranet.comment.held' : 'intranet.comment.posted',
    subject: { kind: commentKind, id: row!.id },
    changes: [
      { table: intranetComment, id: row!.id, fields: [{ column: intranetComment.publicationId, to: publication.id }, { column: intranetComment.moderationState, to: row!.moderationState }] },
      { table: intranetCommentRevision, id: revision.id, fields: [intranetCommentRevision.number] },
      ...attached,
    ],
  });
  if (held) await holdForReview(ctx, await resolveTarget(ctx, { kind: 'comment', id: row!.id }), 'word_list');
  await writeMentions(ctx, { publication, commentId: row!.id, personIds: mentions, authorPersonId: personId, excerpt: body.text, notify: !held });
  if (!held) await tellAfterComment(ctx, { publication, parent, authorPersonId: personId, excerpt: body.text, commentId: row!.id });
  if (clockDeclared()) {
    await trackItem(ctx, { clock: commentClock, item: { kind: commentKind, id: row!.id }, personIds: [personId], fields: { publishedOn: intranetToday(ctx) } });
  }
  return { row: row!, held };
}

/** The author replied to and the author of the post are told, each only if they can see it and are not the writer. */
async function tellAfterComment(ctx: CommandContext, input: { publication: PublicationRow; parent: CommentRow | null; authorPersonId: Id; excerpt: string; commentId: Id }): Promise<void> {
  const labels = await personLabels(ctx, [input.authorPersonId]);
  const author = labels.get(input.authorPersonId)?.name ?? '—';
  const excerpt = excerptOf(input.excerpt, 120) || '—';
  const sees = async (personId: Id) => (await canSee(ctx, await subjectOf(ctx, personId), input.publication)).visible;
  const subject = { kind: publicationKind, id: input.publication.id };
  const replied = input.parent?.authorPersonId ?? null;
  if (replied && replied !== input.authorPersonId && await sees(replied)) {
    await emit(ctx, { type: replyType, recipients: [{ personId: replied }], subject, params: { author, excerpt }, key: `intranet.reply:${input.commentId}` });
  }
  const owner = input.publication.kind === 'post' ? input.publication.authorPersonId : null;
  if (owner && owner !== input.authorPersonId && owner !== replied && await sees(owner)) {
    await emit(ctx, {
      type: commentsOnMyPostType,
      recipients: [{ personId: owner }],
      subject,
      params: { publicationId: input.publication.id, excerpt },
      key: `intranet.comments:${input.commentId}`,
    });
  }
}

export const comment = defineCommand('intranet.comment', async (ctx, input: CommentInput): Promise<{ id: Id; version: number; held: boolean }> => {
  const { row, held } = await writeComment(ctx, input);
  return { id: row.id, version: row.version, held };
});

/** A comment of the actor's own, locked, refused when it is gone. */
async function ownComment(ctx: CommandContext, id: Id): Promise<{ row: CommentRow; personId: Id }> {
  const personId = await linkedPersonOf(ctx);
  const row = await findComment(ctx, id, { lock: true });
  ctx.expectVersion(row.version);
  if (personId === null || row.authorPersonId !== personId) throw notAllowed('not_author');
  return { row, personId };
}

export const editComment = defineCommand('intranet.editComment', async (ctx, input: { id: Id; bodyHtml: string; mentions?: readonly Id[] | null }): Promise<{ id: Id; version: number; held: boolean }> => {
  if (!ctx.can(INTRANET_POST)) throw noPermission(INTRANET_POST);
  const { row, personId } = await ownComment(ctx, input.id);
  if (row.deletedAt !== null || row.erasedAt !== null) throw refuse('domain_rule_violated', 'comment_deleted');
  if (row.moderationState === 'removed' || row.moderationState === 'hidden_under_review') throw refuse('domain_rule_violated', 'comment_under_moderation');
  const publication = await findPublicationRow(ctx, row.publicationId);
  await requireParticipation(ctx, { personId, spaceId: publication.spaceId, kind: 'edit' });
  const body = cleanBody(input.bodyHtml, COMMENT_MAX);
  const held = row.moderationState === 'held' || await wordListHolds(ctx, body.text);
  const revision = await addRevision(ctx, row, row.revisions + 1, body);
  const [saved] = await ctx.tx.update(intranetComment)
    .set({ currentRevisionId: revision.id, revisions: row.revisions + 1, moderationState: held ? 'held' : row.moderationState, version: row.version + 1 })
    .where(eq(intranetComment.id, row.id)).returning();
  await recordAuditEvent(ctx, {
    action: 'intranet.comment.edited',
    subject: { kind: commentKind, id: row.id },
    changes: [{ table: intranetComment, id: row.id, fields: [{ column: intranetComment.currentRevisionId, from: row.currentRevisionId, to: revision.id }] }],
  });
  if (held && row.moderationState !== 'held') await holdForReview(ctx, await resolveTarget(ctx, { kind: 'comment', id: row.id }), 'word_list');
  await writeMentions(ctx, { publication, commentId: row.id, personIds: cleanMentions(input.mentions), authorPersonId: personId, excerpt: body.text, notify: !held });
  return { id: saved!.id, version: saved!.version, held };
});

/** The author deletes their own comment: hidden at once, restorable for 30 days unless a case holds it. */
export async function deleteOwnComment(ctx: CommandContext, id: Id): Promise<{ id: Id; version: number }> {
  const { row, personId } = await ownComment(ctx, id);
  if (row.deletedAt !== null || row.erasedAt !== null) throw refuse('domain_rule_violated', 'already_deleted');
  const now = ctx.clock.now();
  const [saved] = await ctx.tx.update(intranetComment).set({ deletedAt: now, version: row.version + 1 }).where(eq(intranetComment.id, row.id)).returning();
  await recordAuditEvent(ctx, {
    action: 'intranet.comment.deleted_by_author',
    subject: { kind: commentKind, id: row.id },
    changes: [{ table: intranetComment, id: row.id, fields: [{ column: intranetComment.deletedAt, from: null, to: now }] }],
  });
  // With a moderation case the comment stays with moderation, under the case's own retention.
  if (clockDeclared() && !await hasCase(ctx, { kind: 'comment', id: row.id })) {
    await trackItem(ctx, { clock: commentClock, item: { kind: commentKind, id: row.id }, personIds: [personId], fields: { deletedOn: intranetToday(ctx) } });
  }
  return { id: saved!.id, version: saved!.version };
}

/** The author restores a comment they deleted, within 30 days. */
export async function restoreOwnComment(ctx: CommandContext, id: Id): Promise<{ id: Id; version: number }> {
  const { row, personId } = await ownComment(ctx, id);
  if (row.deletedAt === null || row.erasedAt !== null) throw refuse('domain_rule_violated', 'not_deleted');
  if (!Instant.isAfter(Instant.plus(row.deletedAt, Duration.hours(OWN_DELETION_DAYS * 24)), ctx.clock.now())) throw refuse('domain_rule_violated', 'restore_window_passed');
  const [saved] = await ctx.tx.update(intranetComment).set({ deletedAt: null, version: row.version + 1 }).where(eq(intranetComment.id, row.id)).returning();
  await recordAuditEvent(ctx, {
    action: 'intranet.comment.restored_by_author',
    subject: { kind: commentKind, id: row.id },
    changes: [{ table: intranetComment, id: row.id, fields: [{ column: intranetComment.deletedAt, from: row.deletedAt, to: null }] }],
  });
  if (clockDeclared()) {
    await trackItem(ctx, { clock: commentClock, item: { kind: commentKind, id: row.id }, personIds: [personId], fields: { deletedOn: null } });
  }
  return { id: saved!.id, version: saved!.version };
}

/** One comment as a thread shows it. */
export interface CommentView {
  readonly id: Id;
  readonly parentId: Id | null;
  readonly author: PersonLabel | null;
  readonly state: ShownState;
  /** The sanitized text; `null` for a tombstone. */
  readonly bodyHtml: string | null;
  /** The reason a removal gives, shown in place. */
  readonly removalReason: string | null;
  readonly edited: boolean;
  readonly postedAt: Instant;
  readonly mine: boolean;
  /** The author's own appeal path, for a removal of their comment. */
  readonly appeal: { readonly caseId: Id; readonly canAppeal: boolean; readonly appealed: boolean; readonly version: number } | null;
  readonly reactions: ReactionSummary;
  /** People the comment names: a chip, or plain text for whoever cannot see it, left or is hidden. */
  readonly mentions: readonly { readonly person: PersonLabel; readonly chip: boolean }[];
  /** Its images (with the display image linked) and files; none for a tombstone. */
  readonly attachments: readonly AttachmentView[];
  readonly attachmentDecisions: readonly AuthorCaseView[];
  readonly version: number;
}

export interface ThreadView {
  readonly publicationId: Id;
  readonly comments: readonly CommentView[];
  readonly commentsOpen: boolean;
  /** The viewer may write here (Permission, policy); the guidelines and restriction are checked on write. */
  readonly canComment: boolean;
  readonly reactions: ReactionSummary;
  readonly mentions: readonly MentionView[];
  readonly guidelines: Pick<GuidelinesView, 'version' | 'confirmed'>;
}

/** Every comment of a Publication the viewer sees, as a thread. */
export async function threadOf(ctx: OperationContext, publication: PublicationRow, subject: Subject): Promise<ThreadView> {
  const rows = await ctx.tx.select().from(intranetComment)
    .where(and(eq(intranetComment.organizationId, ctx.organization.id), eq(intranetComment.publicationId, publication.id)))
    .orderBy(asc(intranetComment.postedAt), asc(intranetComment.id));
  const revisionIds = rows.map(row => row.currentRevisionId).filter((id): id is Id => id !== null);
  const revisions = revisionIds.length > 0
    ? await ctx.tx.select().from(intranetCommentRevision).where(and(eq(intranetCommentRevision.organizationId, ctx.organization.id), inArray(intranetCommentRevision.id, revisionIds)))
    : [];
  const labels = await personLabels(ctx, rows.map(row => row.authorPersonId).filter((id): id is Id => id !== null));
  const refs = [{ kind: 'publication' as const, id: publication.id }, ...rows.map(row => ({ kind: 'comment' as const, id: row.id }))];
  const reactions = await reactionSummaries(ctx, subject.personId, refs);
  const reasons = await removalReasons(ctx, refs);
  const ownCases = await authorCases(ctx, subject.personId, rows.filter(row => row.authorPersonId === subject.personId).map(row => ({ kind: 'comment' as const, id: row.id })));
  const mentions = await mentionsOf(ctx, publication);
  const shownIds = rows.filter((row) => {
    const mine = subject.personId !== null && row.authorPersonId === subject.personId;
    const shown = shownState({ moderation: row.moderationState, deleted: row.deletedAt !== null, erased: row.erasedAt !== null, authorOrModerator: mine || subject.moderator });
    return shown.text || (mine && shown.state === 'deleted_by_author');
  }).map(row => row.id);
  const attachmentRows = await attachmentsOf(ctx, { commentIds: shownIds });
  const files = await attachmentViews(ctx, attachmentRows, 'display');
  const ownCommentIds = new Set(rows.filter(row => row.authorPersonId === subject.personId).map(row => row.id));
  const attachmentDecisions = await authorCases(ctx, subject.personId, attachmentRows.filter(file => file.commentId !== null && ownCommentIds.has(file.commentId))
    .map(file => ({ kind: 'attachment', id: file.documentId })));
  const decisionsByComment = new Map<Id, AuthorCaseView[]>();
  for (const file of attachmentRows) {
    const decision = attachmentDecisions.get(file.documentId);
    if (file.commentId && decision) decisionsByComment.set(file.commentId, [...(decisionsByComment.get(file.commentId) ?? []), decision]);
  }
  const comments: CommentView[] = [];
  for (const row of rows) {
    const mine = subject.personId !== null && row.authorPersonId === subject.personId;
    const shown = shownState({ moderation: row.moderationState, deleted: row.deletedAt !== null, erased: row.erasedAt !== null, authorOrModerator: mine || subject.moderator });
    // A deleted comment is the author's to restore; for everyone else a tombstone.
    const text = shown.text || (mine && shown.state === 'deleted_by_author');
    const revision = revisions.find(item => item.id === row.currentRevisionId);
    const own = ownCases.get(row.id);
    comments.push({
      id: row.id,
      parentId: row.parentId,
      author: shown.state === 'erased' || !row.authorPersonId ? null : labels.get(row.authorPersonId) ?? null,
      state: shown.state,
      bodyHtml: text ? revision?.bodyHtml ?? null : null,
      removalReason: shown.state === 'removed' ? reasons.get(row.id) ?? null : null,
      edited: row.revisions > 1,
      postedAt: row.postedAt,
      mine,
      appeal: own ? { caseId: own.caseId, canAppeal: own.canAppeal, appealed: own.appealed, version: own.version } : null,
      reactions: reactions.get(row.id) ?? emptySummary(),
      mentions: text ? mentions.filter(item => item.commentId === row.id).map(item => ({ person: item.person, chip: item.chip })) : [],
      attachments: text ? files.get(row.id) ?? [] : [],
      attachmentDecisions: decisionsByComment.get(row.id) ?? [],
      version: row.version,
    });
  }
  const current = await currentGuidelines(ctx);
  return {
    publicationId: publication.id,
    comments,
    commentsOpen: publication.commentPolicy === 'open',
    canComment: ctx.can(INTRANET_POST) && subject.personId !== null && await commentBlock(ctx, publication, subject) === null,
    reactions: reactions.get(publication.id) ?? emptySummary(),
    mentions: mentions.filter(item => item.commentId === null),
    guidelines: { version: current.number, confirmed: subject.personId !== null && await confirmedGuidelines(ctx, subject.personId, current.number) },
  };
}

export const thread = defineQuery('intranet.thread', async (ctx, input: { publicationId: Id }): Promise<ThreadView> => {
  if (!ctx.can(INTRANET_VIEW)) throw noPermission(INTRANET_VIEW);
  const publication = await findPublicationRow(ctx, input.publicationId);
  const subject = await readerOf(ctx);
  if (!(await canSee(ctx, subject, publication, { official: true })).visible) {
    const own = publication.kind === 'post' && subject.personId !== null && publication.authorPersonId === subject.personId;
    if (!own) throw notFound('publication');
  }
  return threadOf(ctx, publication, subject);
});

/** How many comments everyone sees on some Publications, by id. */
export async function commentCounts(ctx: OperationContext, publicationIds: readonly Id[]): Promise<Map<Id, number>> {
  const found = new Map<Id, number>();
  if (publicationIds.length === 0) return found;
  const rows = await ctx.tx.select({ publicationId: intranetComment.publicationId, total: sql<number>`count(*)::int` }).from(intranetComment).where(and(
    eq(intranetComment.organizationId, ctx.organization.id),
    inArray(intranetComment.publicationId, [...new Set(publicationIds)]),
    eq(intranetComment.moderationState, 'clear'),
    isNull(intranetComment.deletedAt),
    isNull(intranetComment.erasedAt),
  )).groupBy(intranetComment.publicationId);
  for (const row of rows) found.set(row.publicationId, Number(row.total));
  return found;
}

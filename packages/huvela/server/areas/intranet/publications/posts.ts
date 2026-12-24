/**
 * Posts: a Publication a person writes in their own name in a Space where they may post, with its
 * images and PDF files.
 *
 * - Where: the Mural (one per Organization, a Rule-bound Space for every employee, intern and
 *   officer, made on first use) or any other Space whose posting rule lets its members post; in
 *   other Rule-bound Spaces only their owners post; never the Company Space, which holds
 *   announcements only.
 * - `savePost(ctx, { id?, spaceId?, bodyHtml, locale?, mentions?, commentsOpen? })`: publishes at
 *   once, or edits the author's own post (send its version) as a new revision, shown "edited". The
 *   guidelines, a Publishing Restriction and the rate limit are checked first. A text the word list
 *   holds is `held` for a moderator, seen only by its author and moderators, and tells nobody.
 * - `deleteOwn(ctx, { kind, id })` and `restoreOwn(ctx, { kind, id })`, for a post or a comment:
 *   deleted by the author, it is hidden at once and restorable for 30 days, then purged by its
 *   item clock; with a moderation case it stays with moderation.
 *
 * Hidden: the Mural's Audience, the posting rule, the sanitized body and its plain text, revisions
 * as immutable versions, mention resolution, and every clock.
 */
import { and, eq } from 'drizzle-orm';
import { linkedPersonOf } from '../../../kernel/access';
import { recordAuditEvent } from '../../../kernel/audit';
import { type CommandContext, type OperationContext, defineCommand, defineQuery } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import { publish as publishEvent } from '../../../kernel/outbox';
import { declarations, trackItem } from '../../../kernel/privacy';
import { Duration } from '../../../kernel/quantities';
import { Instant } from '../../../kernel/time';
import { findSpace, ownsSpace, writeSpace } from '../spaces/spaces';
import { isRepresentative } from '../spaces/boards';
import { cleanBody, deleteOwnComment, restoreOwnComment } from '../interactions/comments';
import { OWN_DELETION_DAYS, POST_MAX, type TargetKind } from '../interactions/domain/model';
import { notAllowed, refuse as refuseInteraction } from '../interactions/errors';
import { confirmedGuidelines, currentGuidelines, requireParticipation } from '../interactions/guidelines';
import { SOCIAL_ACTIVITY, SOCIAL_RETENTION } from '../interactions/kinds';
import { cleanMentions, writeMentions } from '../interactions/mentions';
import { postClock } from '../interactions/signals';
import { postOf, resolveTarget } from '../interactions/targets';
import { authorCases, hasCase, holdForReview } from '../moderation/cases';
import { allSpacesRestriction } from '../moderation/restrictions';
import { wordListHolds } from '../moderation/words';
import { addVersion } from './content';
import {
  type AttachmentInput, type AttachmentPlan, type AttachmentRow, attachmentLegalEntity, attachmentsOfVersion, planAttachments, writeAttachments,
} from './attachments';
import { POST_CATEGORY, type PostingRule, VARIANT_LOCALES, type VariantLocale, isVariantLocale } from './domain/model';
import { noPermission, notFound } from './errors';
import { INTRANET_POST, intranetToday, publicationKind, spaceKind } from './kinds';
import { intranetPost, intranetPostingRule, intranetPublication } from './schema';
import { publicationPublished } from './signals';
import { BUILT_IN_SPACE_KINDS } from './domain/visibility';
import { type PublicationRow, type SpaceRow, openSpaces, readerOf } from './visibility';

/** The name the Mural is stored under; screens show its translated name. */
export const MURAL_NAME = 'Mural';

/** Who the Mural admits: every employee, intern and officer of the Organization. */
const MURAL_AUDIENCE = { groups: [[{ kind: 'relationship_kind', values: ['employee', 'intern', 'officer'] }]] };

const clockDeclared = (): boolean => declarations().some(entry => entry.declaration.activity === SOCIAL_ACTIVITY);

/** The Organization's Mural, if it was made. */
export async function mural(ctx: OperationContext): Promise<SpaceRow | null> {
  const [rule] = await ctx.tx.select().from(intranetPostingRule)
    .where(and(eq(intranetPostingRule.organizationId, ctx.organization.id), eq(intranetPostingRule.mural, true)));
  return rule ? findSpace(ctx, rule.spaceId) : null;
}

/** The Mural, made on first use (and by the demo). */
export async function ensureMural(ctx: CommandContext, options: { readonly newId?: Id } = {}): Promise<SpaceRow> {
  const existing = await mural(ctx);
  if (existing) return existing;
  const space = await writeSpace(ctx, {
    ...(options.newId ? { newId: options.newId } : {}),
    name: MURAL_NAME,
    description: null,
    audience: MURAL_AUDIENCE,
  });
  const [rule] = await ctx.tx.insert(intranetPostingRule).values({ organizationId: ctx.organization.id, spaceId: space.id, mural: true, posting: 'members' })
    .returning({ id: intranetPostingRule.id });
  await recordAuditEvent(ctx, {
    action: 'intranet.mural.created',
    subject: { kind: spaceKind, id: space.id },
    changes: [{ table: intranetPostingRule, id: rule!.id, fields: [{ column: intranetPostingRule.mural, to: true }, { column: intranetPostingRule.posting, to: 'members' }] }],
  });
  return space;
}

/** Who posts in a Space: the Company Space nobody, the Mural and Spaces whose rule says so its members, others their owners. */
export async function postingRuleOf(ctx: OperationContext, space: SpaceRow): Promise<PostingRule | 'none'> {
  if (space.kind === 'company' || space.kind === 'welcome' || space.kind === 'representatives_board') return 'none';
  const [rule] = await ctx.tx.select().from(intranetPostingRule)
    .where(and(eq(intranetPostingRule.organizationId, ctx.organization.id), eq(intranetPostingRule.spaceId, space.id)));
  return rule?.posting ?? 'owners';
}

/** Whether the actor's Person may post in a Space now (the Permission is checked by the caller). */
export async function mayPostIn(ctx: OperationContext, space: SpaceRow, personId: Id): Promise<boolean> {
  if (space.state !== 'active') return false;
  if (space.kind === 'representatives_board') return isRepresentative(ctx, space, personId);
  if (space.kind === 'community') {
    const { communityRoles, eligibleForCommunity, membershipOf } = await import('../spaces/membership');
    return await eligibleForCommunity(ctx, space, personId)
      && (await membershipOf(ctx, space.id, personId))?.state === 'member'
      && (await communityRoles(ctx, space)).some(role => role.role === 'owner');
  }
  const rule = await postingRuleOf(ctx, space);
  if (rule === 'none') return false;
  if (!(await openSpaces(ctx, await readerOf(ctx))).has(space.id)) return false;
  return rule === 'members' || await ownsSpace(ctx, space, personId);
}

export interface SavePostInput {
  readonly id?: Id | null;
  /** Default: the Mural. Fixed once created: a Publication never moves. */
  readonly spaceId?: Id | null;
  readonly bodyHtml: string;
  /** The language it is written in; default `pt-br`. */
  readonly locale?: string | null;
  /** Persons it names (at most ten). */
  readonly mentions?: readonly Id[] | null;
  /** Default open. */
  readonly commentsOpen?: boolean | null;
  /** Its images and PDF files, in order; on an edit, absent keeps the current ones. */
  readonly attachments?: readonly AttachmentInput[] | null;
}

async function findPost(ctx: OperationContext, id: Id, options: { lock?: boolean } = {}): Promise<PublicationRow> {
  const query = ctx.tx.select().from(intranetPublication).where(and(eq(intranetPublication.organizationId, ctx.organization.id), eq(intranetPublication.id, id)));
  const [row] = options.lock ? await query.for('update') : await query;
  if (!row || row.kind !== 'post') throw notFound('publication');
  return row;
}

function localeOf(value: string | null | undefined): VariantLocale {
  const locale = (value ?? 'pt-br').toLowerCase();
  if (!isVariantLocale(locale)) throw refuseInteraction('invalid_input', 'unknown_locale', ['locale'], { allowed: VARIANT_LOCALES.join(', ') });
  return locale;
}

const auditSubject = (row: Pick<PublicationRow, 'id'>) => ({ kind: publicationKind, id: row.id });

/**
 * The attachments a post's save asks for, checked. Communities and the
 * Representatives' Board take none.
 */
function attachmentPlan(space: SpaceRow, input: { readonly inputs: readonly AttachmentInput[] | null | undefined; readonly current: readonly AttachmentRow[] }): AttachmentPlan {
  const plan = planAttachments({ ...input, owner: 'version' });
  if ((space.kind === 'community' || space.kind === 'representatives_board') && plan.items.length > 0) throw refuseInteraction('domain_rule_violated', 'attachments_not_in_communities', ['attachments']);
  return plan;
}

/** Writes a post version's attachments, kept under the writer's Legal Entity with the post's retention. */
async function writePostAttachments(ctx: CommandContext, input: { readonly plan: AttachmentPlan; readonly publicationId: Id; readonly versionId: Id; readonly personId: Id }) {
  return writeAttachments(ctx, {
    plan: input.plan,
    publicationId: input.publicationId,
    versionId: input.versionId,
    subject: { kind: publicationKind, id: input.publicationId },
    legalEntityId: () => attachmentLegalEntity(ctx, { personId: input.personId }),
    retentionRule: SOCIAL_RETENTION,
  });
}

/** Writes a post as the actor, with its audit event and notices; the command and the demo come here. */
export async function writePost(ctx: CommandContext, input: SavePostInput & { readonly newId?: Id }): Promise<{ row: PublicationRow; held: boolean }> {
  if (!ctx.can(INTRANET_POST)) throw noPermission(INTRANET_POST);
  const personId = await linkedPersonOf(ctx);
  if (personId === null) throw notAllowed('no_person');
  const locale = localeOf(input.locale);
  const body = cleanBody(input.bodyHtml, POST_MAX);
  const mentions = cleanMentions(input.mentions);
  const variants = [{ locale, title: '', bodyHtml: body.html }];
  const now = ctx.clock.now();

  if (!input.id) {
    const space = input.spaceId ? await findSpace(ctx, input.spaceId) : await ensureMural(ctx);
    if (!await mayPostIn(ctx, space, personId)) throw notAllowed('cannot_post_here');
    await requireParticipation(ctx, { personId, spaceId: space.id, kind: 'post' });
    const plan = attachmentPlan(space, { inputs: input.attachments, current: [] });
    const board = space.kind === 'representatives_board';
    const held = !board && await wordListHolds(ctx, body.text);
    const [created] = await ctx.tx.insert(intranetPublication).values({
      organizationId: ctx.organization.id,
      ...(input.newId ? { id: input.newId } : {}),
      spaceId: space.id,
      kind: 'post',
      authorPersonId: personId,
      lifecycle: 'published',
      moderationState: held ? 'held' : 'clear',
      category: POST_CATEGORY,
      priority: 'normal',
      publishedAt: now,
      commentPolicy: board || input.commentsOpen === false ? 'closed' : 'open',
    }).returning();
    const added = await addVersion(ctx, {
      publicationId: created!.id,
      content: { category: POST_CATEGORY, priority: 'normal', authoritativeLocale: locale, audienceVersionId: null, variants },
      changeKind: 'minor',
      changeNote: null,
    });
    const [row] = await ctx.tx.update(intranetPublication).set({ currentVersionId: added.version.id, publishedVersionId: added.version.id })
      .where(and(eq(intranetPublication.organizationId, ctx.organization.id), eq(intranetPublication.id, created!.id))).returning();
    const [postRow] = await ctx.tx.insert(intranetPost).values({ organizationId: ctx.organization.id, publicationId: row!.id }).returning({ id: intranetPost.id });
    const attached = await writePostAttachments(ctx, { plan, publicationId: row!.id, versionId: added.version.id, personId });
    await recordAuditEvent(ctx, {
      action: held ? 'intranet.post.held' : 'intranet.post.published',
      subject: auditSubject(row!),
      changes: [
        { table: intranetPublication, id: row!.id, fields: [{ column: intranetPublication.spaceId, to: space.id }, { column: intranetPublication.moderationState, to: row!.moderationState }] },
        { table: intranetPost, id: postRow!.id, fields: [intranetPost.publicationId] },
        ...added.changes,
        ...attached,
      ],
    });
    if (held) await holdForReview(ctx, await resolveTarget(ctx, { kind: 'publication', id: row!.id }), 'word_list');
    if (!board) await writeMentions(ctx, { publication: row!, commentId: null, personIds: mentions, authorPersonId: personId, excerpt: body.text, notify: !held });
    await publishEvent(ctx, publicationPublished, {
      subject: { kind: publicationKind, id: row!.id },
      data: { publicationId: row!.id, kind: 'post', spaceId: space.id, versionId: added.version.id, number: added.version.number, first: true },
    });
    if (clockDeclared()) await trackItem(ctx, { clock: postClock, item: auditSubject(row!), personIds: [personId], fields: { publishedOn: intranetToday(ctx) } });
    return { row: row!, held };
  }

  const row = await findPost(ctx, input.id, { lock: true });
  ctx.expectVersion(row.version);
  if (row.authorPersonId !== personId) throw notAllowed('not_author');
  if (input.spaceId && input.spaceId !== row.spaceId) throw refuseInteraction('invalid_input', 'space_fixed', ['spaceId']);
  const post = await postOf(ctx, row.id);
  if (row.lifecycle === 'archived' || (post && (post.deletedAt !== null || post.erasedAt !== null))) throw refuseInteraction('domain_rule_violated', 'post_deleted');
  if (row.moderationState === 'removed' || row.moderationState === 'hidden_under_review') throw refuseInteraction('domain_rule_violated', 'post_under_moderation');
  await requireParticipation(ctx, { personId, spaceId: row.spaceId, kind: 'edit' });
  const space = await findSpace(ctx, row.spaceId);
  const board = space.kind === 'representatives_board';
  if (board && !await isRepresentative(ctx, space, personId)) throw notAllowed('cannot_post_here');
  const plan = attachmentPlan(space, { inputs: input.attachments, current: await attachmentsOfVersion(ctx, row.publishedVersionId) });
  const held = !board && (row.moderationState === 'held' || await wordListHolds(ctx, body.text));
  const added = await addVersion(ctx, {
    publicationId: row.id,
    content: { category: POST_CATEGORY, priority: 'normal', authoritativeLocale: locale, audienceVersionId: null, variants },
    changeKind: 'minor',
    changeNote: null,
  });
  const attached = await writePostAttachments(ctx, { plan, publicationId: row.id, versionId: added.version.id, personId });
  const [saved] = await ctx.tx.update(intranetPublication).set({
    currentVersionId: added.version.id,
    publishedVersionId: added.version.id,
    moderationState: held ? 'held' : row.moderationState,
    ...(input.commentsOpen === undefined || input.commentsOpen === null ? {} : { commentPolicy: input.commentsOpen && !board ? 'open' as const : 'closed' as const }),
    version: row.version + 1,
  }).where(and(eq(intranetPublication.organizationId, ctx.organization.id), eq(intranetPublication.id, row.id))).returning();
  await recordAuditEvent(ctx, {
    action: 'intranet.post.edited',
    subject: auditSubject(row),
    changes: [{ table: intranetPublication, id: row.id, fields: [{ column: intranetPublication.publishedVersionId, from: row.publishedVersionId, to: added.version.id }] }, ...added.changes, ...attached],
  });
  if (held && row.moderationState !== 'held') await holdForReview(ctx, await resolveTarget(ctx, { kind: 'publication', id: row.id }), 'word_list');
  if (!board) await writeMentions(ctx, { publication: saved!, commentId: null, personIds: mentions, authorPersonId: personId, excerpt: body.text, notify: !held });
  return { row: saved!, held };
}

export const savePost = defineCommand('intranet.savePost', async (ctx, input: SavePostInput): Promise<{ id: Id; version: number; held: boolean }> => {
  const { row, held } = await writePost(ctx, input);
  return { id: row.id, version: row.version, held };
});

/** The author's own post, locked. */
async function ownPost(ctx: CommandContext, id: Id): Promise<{ row: PublicationRow; personId: Id; deletedAt: Instant | null }> {
  const row = await findPost(ctx, id, { lock: true });
  ctx.expectVersion(row.version);
  const personId = await linkedPersonOf(ctx);
  if (personId === null || row.authorPersonId !== personId) throw notAllowed('not_author');
  const post = await postOf(ctx, row.id);
  if (post?.erasedAt) throw refuseInteraction('domain_rule_violated', 'post_deleted');
  return { row, personId, deletedAt: post?.deletedAt ?? null };
}

export interface OwnTargetInput {
  readonly kind: TargetKind;
  readonly id: Id;
}

/** Deletes the actor's own post or comment (send its version). */
export const deleteOwn = defineCommand('intranet.deleteOwn', async (ctx, input: OwnTargetInput): Promise<{ id: Id; version: number }> => {
  if (input.kind === 'comment') return deleteOwnComment(ctx, input.id);
  const { row, personId, deletedAt } = await ownPost(ctx, input.id);
  if (deletedAt !== null) throw refuseInteraction('domain_rule_violated', 'already_deleted');
  const now = ctx.clock.now();
  await ctx.tx.update(intranetPost).set({ deletedAt: now }).where(and(eq(intranetPost.organizationId, ctx.organization.id), eq(intranetPost.publicationId, row.id)));
  const [saved] = await ctx.tx.update(intranetPublication).set({ lifecycle: 'archived', withdrawnAt: now, version: row.version + 1 })
    .where(and(eq(intranetPublication.organizationId, ctx.organization.id), eq(intranetPublication.id, row.id))).returning();
  await recordAuditEvent(ctx, {
    action: 'intranet.post.deleted_by_author',
    subject: auditSubject(row),
    changes: [{ table: intranetPublication, id: row.id, fields: [{ column: intranetPublication.lifecycle, from: row.lifecycle, to: 'archived' }] }],
  });
  if (clockDeclared() && !await hasCase(ctx, { kind: 'publication', id: row.id })) {
    await trackItem(ctx, { clock: postClock, item: auditSubject(row), personIds: [personId], fields: { deletedOn: intranetToday(ctx) } });
  }
  return { id: saved!.id, version: saved!.version };
});

/** Restores the actor's own post or comment within 30 days of deleting it (send its version). */
export const restoreOwn = defineCommand('intranet.restoreOwn', async (ctx, input: OwnTargetInput): Promise<{ id: Id; version: number }> => {
  if (input.kind === 'comment') return restoreOwnComment(ctx, input.id);
  const { row, personId, deletedAt } = await ownPost(ctx, input.id);
  if (deletedAt === null) throw refuseInteraction('domain_rule_violated', 'not_deleted');
  if (!Instant.isAfter(Instant.plus(deletedAt, Duration.hours(OWN_DELETION_DAYS * 24)), ctx.clock.now())) throw refuseInteraction('domain_rule_violated', 'restore_window_passed');
  await ctx.tx.update(intranetPost).set({ deletedAt: null }).where(and(eq(intranetPost.organizationId, ctx.organization.id), eq(intranetPost.publicationId, row.id)));
  const [saved] = await ctx.tx.update(intranetPublication).set({ lifecycle: 'published', withdrawnAt: null, version: row.version + 1 })
    .where(and(eq(intranetPublication.organizationId, ctx.organization.id), eq(intranetPublication.id, row.id))).returning();
  await recordAuditEvent(ctx, {
    action: 'intranet.post.restored_by_author',
    subject: auditSubject(row),
    changes: [{ table: intranetPublication, id: row.id, fields: [{ column: intranetPublication.lifecycle, from: row.lifecycle, to: 'published' }] }],
  });
  if (clockDeclared()) await trackItem(ctx, { clock: postClock, item: auditSubject(row), personIds: [personId], fields: { deletedOn: null } });
  return { id: saved!.id, version: saved!.version };
});

/** What a post's reader view adds: deletion, the author's moderation case, what the viewer may do. */
export interface PostState {
  readonly deleted: boolean;
  /** Until when the author may restore it. */
  readonly restorableUntil: Instant | null;
  readonly erased: boolean;
  readonly mine: boolean;
  /** The removal and the author's appeal, shown to the author. */
  readonly moderation: { readonly caseId: Id; readonly reason: string | null; readonly canAppeal: boolean; readonly appealed: boolean; readonly version: number } | null;
}

export async function postStateOf(ctx: OperationContext, row: PublicationRow, personId: Id | null): Promise<PostState | null> {
  if (row.kind !== 'post') return null;
  const post = await postOf(ctx, row.id);
  const mine = personId !== null && row.authorPersonId === personId;
  const own = mine ? (await authorCases(ctx, personId, [{ kind: 'publication', id: row.id }])).get(row.id) ?? null : null;
  return {
    deleted: Boolean(post?.deletedAt),
    restorableUntil: post?.deletedAt ? Instant.plus(post.deletedAt, Duration.hours(OWN_DELETION_DAYS * 24)) : null,
    erased: Boolean(post?.erasedAt),
    mine,
    moderation: own ? { caseId: own.caseId, reason: own.reason, canAppeal: own.canAppeal, appealed: own.appealed, version: own.version } : null,
  };
}

/** What the composer needs: where the reader may post, and what stands between them and posting. */
export interface ComposerView {
  /** The Spaces the reader may post in, the Mural first. */
  readonly spaces: readonly { readonly id: Id; readonly name: string; readonly mural: boolean }[];
  /** The Mural is not made yet and the reader would be in it: posting without a Space makes it. */
  readonly muralPending: boolean;
  /** The reader may post at all (the Permission and a linked Person). */
  readonly canPost: boolean;
  readonly guidelines: { readonly version: number; readonly confirmed: boolean };
  /** A Publishing Restriction on every Space, with its end and reason. */
  readonly restriction: { readonly endsAt: Instant; readonly reason: string } | null;
}

export const composer = defineQuery('intranet.composer', async (ctx, _input: Record<string, never>): Promise<ComposerView> => {
  const personId = await linkedPersonOf(ctx);
  const current = await currentGuidelines(ctx);
  if (!ctx.can(INTRANET_POST) || personId === null) {
    return { spaces: [], muralPending: false, canPost: false, guidelines: { version: current.number, confirmed: false }, restriction: null };
  }
  const muralSpace = await mural(ctx);
  const subject = await readerOf(ctx);
  const open = await openSpaces(ctx, subject);
  const spaces: { id: Id; name: string; mural: boolean }[] = [];
  for (const space of open.values()) {
    if (await mayPostIn(ctx, space, personId)) spaces.push({ id: space.id, name: space.name, mural: space.id === muralSpace?.id });
  }
  spaces.sort((a, b) => Number(b.mural) - Number(a.mural) || a.name.localeCompare(b.name));
  const muralPending = muralSpace === null && subject.viewer.stage === 'worker'
    && subject.viewer.kinds.some(kind => (BUILT_IN_SPACE_KINDS as readonly string[]).includes(kind));
  const restriction = await allSpacesRestriction(ctx, personId);
  return {
    spaces,
    muralPending,
    canPost: true,
    guidelines: { version: current.number, confirmed: await confirmedGuidelines(ctx, personId, current.number) },
    restriction: restriction ? { endsAt: restriction.endsAt, reason: restriction.reason } : null,
  };
});

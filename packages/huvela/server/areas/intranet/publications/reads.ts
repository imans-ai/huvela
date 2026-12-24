/**
 * Reading announcements.
 *
 * - `publication(ctx, { id, locale? })`: one announcement for a reader, only if the visibility rule
 *   lets them see it (a not-found otherwise): the variant in their language, else the authoritative
 *   one labelled as a fallback; the byline (Issuer and the everyday name, initials for someone who
 *   left, "a colleague" for someone hidden by a Visibility Restriction); the published versions.
 * - `announcementDraft(ctx, { id })`: the editor's view, for whoever may author it.
 * - `checkPublication(ctx, { id, at? })`: whom the current version addresses and its warnings.
 * - `planning(ctx, { from?, to? })`: what the actor speaks for that is in review, scheduled,
 *   published or expiring in a window, with collisions on one Audience in one day.
 * - `cardsOf`: the cards of rows a read already decided, for the feed and Home.
 */
import { and, eq, inArray, isNotNull, ne, or } from 'drizzle-orm';
import { caseState } from '../../../kernel/approvals';
import { type OperationContext, defineQuery } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import { Instant, LocalDate, TimeZone } from '../../../kernel/time';
import { findSpace } from '../spaces/spaces';
import { type VariantRow, variantsOf, versionsOf } from './content';
import { type ChangeKind, type Lifecycle, type Priority, excerptOf, pickVariant, reviewRequired } from './domain/model';
import { dayOf, pinActive } from './domain/timing';
import type { PublicationWarning } from './domain/warnings';
import { notFound, refuse } from './errors';
import { resolvePublicationRecordLink } from './ports';
import { type IssuerView, findIssuer, issuerView } from './issuers';
import { type Authority, authorityFor, authorityOver, awaitingApproval, findPublication } from './announcements';
import { warningsOf } from './checks';
import { intranetToday } from './kinds';
import { type PersonLabel, personLabels } from './names';
import { intranetIssuer, intranetPublication, intranetPublicationVersion } from './schema';
import { intranetSpace } from '../spaces/schema';
import { type PublicationRow, type SpaceRow, canSee, readerOf } from './visibility';
import { type CardConfirmation, type ReaderConfirmation, cardConfirmations, readerConfirmation } from '../announcements/mine';
import { type AnnouncementAsks, asksOf } from '../announcements/settings';
import { commentCounts } from '../interactions/comments';
import { type ReactionSummary, emptySummary, reactionSummaries } from '../interactions/reactions';
import { type PostState, postStateOf } from './posts';
import { type AttachmentView, attachmentViews, attachmentsOf, attachmentsOfVersion } from './attachments';
import { type AuthorCaseView, authorCases } from '../moderation/cases';

/** An announcement as a feed or Home card shows it. */
export interface PublicationCard {
  readonly id: Id;
  readonly kind: PublicationRow['kind'];
  readonly space: { readonly id: Id; readonly name: string; readonly builtIn: boolean };
  readonly issuer: { readonly id: Id; readonly name: string } | null;
  /** The acting Person; `null` when none is recorded. */
  readonly byline: PersonLabel | null;
  readonly category: string;
  readonly priority: Priority;
  readonly title: string;
  readonly excerpt: string;
  /** The language of the variant shown. */
  readonly locale: string;
  /** The reader's language has no variant: the authoritative one is shown, labelled. */
  readonly fallback: boolean;
  readonly publishedAt: Instant;
  readonly expiresAt: Instant | null;
  readonly pinned: boolean;
  /** Expired, and kept on the Official list. */
  readonly archived: boolean;
  /** The published version's number; above 1, the reader is told versions exist. */
  readonly versionNumber: number;
  /** The reader's Read Confirmation Request, with the notice it carries; `null` when not asked. */
  readonly confirmation: CardConfirmation | null;
  /** How many comments everyone sees. */
  readonly comments: number;
  /** Reaction counts and the reader's own. */
  readonly reactions: ReactionSummary;
  /** Comments are open. */
  readonly commentsOpen: boolean;
  /** A post is held for review or hidden: only its author and moderators see it, flagged. */
  readonly flagged: boolean;
  readonly boardEmployer: boolean;
  readonly readOnlySpace: boolean;
  /**
   * Its images and files in order; on a card each image links its thumbnail, on the full view its
   * display image, every link of a page issued in one batched call.
   */
  readonly attachments: readonly AttachmentView[];
}

export interface PublishedVersion {
  readonly number: number;
  readonly changeKind: ChangeKind;
  readonly changeNote: string | null;
  readonly createdAt: Instant;
}

/** One announcement for a reader. */
export interface PublicationView extends PublicationCard {
  readonly askHr: Awaited<ReturnType<typeof resolvePublicationRecordLink>>;
  readonly canReportAttachments: boolean;
  readonly attachmentDecisions: readonly AuthorCaseView[];
  readonly bodyHtml: string;
  readonly authoritativeLocale: string;
  /** The languages it is written in. */
  readonly locales: readonly string[];
  readonly versions: readonly PublishedVersion[];
  /** The viewer may open the editor. */
  readonly canEdit: boolean;
  /** The reader's own request, state and notice (the Announcements group); `null` when not asked. */
  readonly readConfirmation: ReaderConfirmation | null;
  /** A common-area announcement has a printable notice. */
  readonly commonArea: boolean;
  /** A post's own state (deletion, moderation, what its author may do); `null` for an announcement. */
  readonly post: PostState | null;
  /** The Publication's version, for its author's edits and deletion. */
  readonly version: number;
}

/** The cards of Publications a read already decided are visible, in the given order. */
export async function cardsOf(
  ctx: OperationContext,
  rows: readonly (PublicationRow & { readonly archived?: boolean })[],
  input: { readonly locale: string | null; readonly spaces: ReadonlyMap<Id, SpaceRow>; readonly readerPersonId?: Id | null; readonly rendition?: 'thumb' | 'display' },
): Promise<PublicationCard[]> {
  if (rows.length === 0) return [];
  const confirmations = await cardConfirmations(ctx, input.readerPersonId ?? null, rows.map(row => row.id));
  const versionIds = rows.map(row => row.publishedVersionId!).filter(Boolean);
  const files = await attachmentViews(ctx, await attachmentsOf(ctx, { versionIds }), input.rendition ?? 'thumb');
  const versions = await ctx.tx.select().from(intranetPublicationVersion)
    .where(and(eq(intranetPublicationVersion.organizationId, ctx.organization.id), inArray(intranetPublicationVersion.id, versionIds)));
  const variants = await variantsOf(ctx, versionIds);
  const issuerIds = [...new Set(rows.map(row => row.issuerId).filter((id): id is Id => id !== null))];
  const issuers = issuerIds.length > 0
    ? await ctx.tx.select().from(intranetIssuer).where(and(eq(intranetIssuer.organizationId, ctx.organization.id), inArray(intranetIssuer.id, issuerIds)))
    : [];
  const labels = await personLabels(ctx, rows.map(row => row.authorPersonId).filter((id): id is Id => id !== null));
  const comments = await commentCounts(ctx, rows.map(row => row.id));
  const reactions = await reactionSummaries(ctx, input.readerPersonId ?? null, rows.map(row => ({ kind: 'publication' as const, id: row.id })));
  const now = ctx.clock.now();
  const cards: PublicationCard[] = [];
  for (const row of rows) {
    const version = versions.find(item => item.id === row.publishedVersionId);
    const space = input.spaces.get(row.spaceId);
    if (!version || !space) continue;
    const picked = pickVariant(variants.get(version.id) ?? [], { locale: input.locale, authoritative: version.authoritativeLocale });
    if (!picked) continue;
    const issuer = issuers.find(item => item.id === row.issuerId);
    cards.push({
      id: row.id,
      kind: row.kind,
      space: { id: space.id, name: space.name, builtIn: space.kind === 'company' },
      issuer: issuer && space.kind !== 'welcome' && (space.kind !== 'representatives_board' || row.boardEmployer) ? { id: issuer.id, name: issuer.name } : null,
      byline: space.kind !== 'welcome' && row.authorPersonId ? labels.get(row.authorPersonId) ?? null : null,
      category: row.category,
      priority: row.priority,
      title: picked.variant.title,
      excerpt: excerptOf(picked.variant.bodyText),
      locale: picked.variant.locale,
      fallback: picked.fallback,
      publishedAt: row.publishedAt!,
      expiresAt: row.expiresAt,
      pinned: pinActive(row.pinnedUntil, now),
      archived: row.archived ?? false,
      versionNumber: version.number,
      confirmation: confirmations.get(row.id) ?? null,
      comments: comments.get(row.id) ?? 0,
      reactions: reactions.get(row.id) ?? emptySummary(),
      commentsOpen: row.commentPolicy === 'open',
      flagged: row.moderationState !== 'clear',
      boardEmployer: row.boardEmployer,
      readOnlySpace: space.kind === 'welcome' || space.kind === 'representatives_board',
      attachments: files.get(version.id) ?? [],
    });
  }
  return cards;
}

/** One announcement for a reader the visibility rule lets see it. */
export const publication = defineQuery('intranet.publication', async (ctx, input: { id: Id; locale?: string | null }): Promise<PublicationView> => {
  const row = await findAnyPublication(ctx, input.id);
  const subject = await readerOf(ctx);
  const space = await findSpace(ctx, row.spaceId);
  const decided = await canSee(ctx, subject, row, { official: true, space });
  const post = await postStateOf(ctx, row, subject.personId);
  // The author of a post they deleted still reads it, to restore it.
  if (!decided.visible && !(post?.mine && post.deleted)) throw notFound('publication');
  const archived = decided.visible ? decided.archived : false;
  const [card] = await cardsOf(ctx, [{ ...row, archived }], { locale: input.locale ?? null, spaces: new Map([[space.id, space]]), readerPersonId: subject.personId, rendition: 'display' });
  if (!card) throw notFound('publication');
  const versions = (await versionsOf(ctx, row.id));
  const published = versions.find(item => item.id === row.publishedVersionId)!;
  const variants = (await variantsOf(ctx, [published.id])).get(published.id) ?? [];
  const shown = variants.find(item => item.locale === card.locale)!;
  const issuer = row.issuerId ? await findIssuer(ctx, row.issuerId) : null;
  const ownFiles = subject.personId !== null && subject.personId === row.authorPersonId
    ? await attachmentsOfVersion(ctx, published.id)
    : [];
  const attachmentDecisions = await authorCases(ctx, subject.personId, ownFiles.map(file => ({ kind: 'attachment', id: file.documentId })));
  return {
    ...card,
    bodyHtml: shown.bodyHtml,
    askHr: !post && space.kind !== 'welcome' && space.kind !== 'representatives_board'
      ? await resolvePublicationRecordLink(ctx, 'services.ask_hr', null)
      : null,
    authoritativeLocale: published.authoritativeLocale,
    locales: variants.map(item => item.locale),
    versions: versions.filter(item => item.number <= published.number).map(item => ({
      number: item.number, changeKind: item.changeKind, changeNote: item.changeNote, createdAt: item.createdAt,
    })),
    canEdit: post ? post.mine && !post.deleted && row.moderationState !== 'removed' : issuer !== null && await authorityOver(ctx, space, issuer) !== null,
    readConfirmation: post ? null : await readerConfirmation(ctx, row, subject.personId),
    commonArea: !post && !published.showsChildren && (await asksOf(ctx, row.id)).commonArea,
    post,
    version: row.version,
    attachmentDecisions: [...attachmentDecisions.values()],
    canReportAttachments: space.kind !== 'welcome' && decided.visible && subject.personId !== null && subject.personId !== row.authorPersonId,
  };
});

/** A Post or an announcement (the `events` group has its own reads). */
async function findAnyPublication(ctx: OperationContext, id: Id): Promise<PublicationRow> {
  const [row] = await ctx.tx.select().from(intranetPublication).where(and(eq(intranetPublication.organizationId, ctx.organization.id), eq(intranetPublication.id, id)));
  if (row?.kind === 'post') return row;
  return findPublication(ctx, id);
}

/** An announcement as its editor shows it. */
export interface AnnouncementDraftView {
  readonly id: Id;
  readonly version: number;
  readonly space: { readonly id: Id; readonly name: string; readonly builtIn: boolean; readonly kind: SpaceRow['kind'] };
  readonly issuer: IssuerView;
  readonly authority: Authority;
  readonly lifecycle: Lifecycle;
  readonly category: string;
  readonly priority: Priority;
  readonly authoritativeLocale: string;
  readonly variants: readonly { readonly locale: string; readonly title: string; readonly bodyHtml: string }[];
  readonly audienceVersion: Id | null;
  readonly expiresAt: Instant | null;
  readonly scheduledAt: Instant | null;
  readonly publishedAt: Instant | null;
  readonly pinnedUntil: Instant | null;
  readonly commentsOpen: boolean;
  readonly currentNumber: number;
  /** The number of the version readers get, if it published. */
  readonly publishedNumber: number | null;
  readonly reviewRequired: boolean;
  /** The current version is approved (or needs no approval). */
  readonly approved: boolean;
  readonly review: { readonly caseId: Id; readonly state: string } | null;
  readonly withdrawnReason: string | null;
  readonly versions: readonly PublishedVersion[];
  /** What it asks of its readers; confirmation is fixed once it published. */
  readonly asks: AnnouncementAsks;
  readonly showsChildren: boolean;
  readonly imageAuthorization: { readonly reference: string | null; readonly documentId: Id | null } | null;
  /** The current version's images and files, each image with its thumbnail linked. */
  readonly attachments: readonly AttachmentView[];
}

const plainVariant = (row: VariantRow) => ({ locale: row.locale, title: row.title, bodyHtml: row.bodyHtml });

export const announcementDraft = defineQuery('intranet.announcementDraft', async (ctx, input: { id: Id }): Promise<AnnouncementDraftView> => {
  const row = await findPublication(ctx, input.id);
  const { space, issuer, authority } = await authorityFor(ctx, row);
  const versions = await versionsOf(ctx, row.id);
  const current = versions.find(item => item.id === row.currentVersionId)!;
  const published = versions.find(item => item.id === row.publishedVersionId) ?? null;
  const variants = (await variantsOf(ctx, [current.id])).get(current.id) ?? [];
  const review = row.approvalCaseId ? await caseState(ctx, { caseId: row.approvalCaseId }) : null;
  const asks = await asksOf(ctx, row.id);
  const files = await attachmentViews(ctx, await attachmentsOfVersion(ctx, current.id), 'thumb');
  return {
    id: row.id,
    version: row.version,
    space: { id: space.id, name: space.name, builtIn: space.kind === 'company', kind: space.kind },
    issuer: issuerView(issuer),
    authority,
    lifecycle: row.lifecycle,
    category: current.category,
    priority: current.priority,
    authoritativeLocale: current.authoritativeLocale,
    variants: variants.map(plainVariant),
    audienceVersion: current.audienceVersionId,
    expiresAt: row.expiresAt,
    scheduledAt: row.scheduledAt,
    publishedAt: row.publishedAt,
    pinnedUntil: row.pinnedUntil,
    commentsOpen: row.commentPolicy === 'open',
    currentNumber: current.number,
    publishedNumber: published?.number ?? null,
    reviewRequired: space.kind !== 'representatives_board' && reviewRequired({ priority: current.priority, issuerReviewsAll: issuer.reviewAll || space.kind === 'welcome', confirmationRequired: asks.confirmationRequired, commonArea: asks.commonArea, showsChildren: current.showsChildren }),
    approved: space.kind === 'representatives_board' || !awaitingApproval({ ...row, priority: current.priority }, issuer, asks, current.showsChildren, space.kind === 'welcome'),
    review: review ? { caseId: review.caseId, state: review.state } : null,
    withdrawnReason: row.withdrawnReason,
    versions: versions.map(item => ({ number: item.number, changeKind: item.changeKind, changeNote: item.changeNote, createdAt: item.createdAt })),
    asks,
    showsChildren: current.showsChildren,
    imageAuthorization: current.imageAuthorized ? { reference: current.imageAuthorizationReference, documentId: current.imageAuthorizationDocumentId } : null,
    attachments: files.get(current.id) ?? [],
  };
});

export interface CheckPublicationView {
  readonly at: Instant;
  readonly addressed: number;
  readonly warnings: readonly PublicationWarning[];
  readonly reviewRequired: boolean;
  readonly approved: boolean;
}

/** Whom the current version addresses if it publishes at `at` (default now), and its warnings. */
export const checkPublication = defineQuery('intranet.checkPublication', async (ctx, input: { id: Id; at?: Instant | null }): Promise<CheckPublicationView> => {
  const row = await findPublication(ctx, input.id);
  const { issuer, space } = await authorityFor(ctx, row);
  const now = ctx.clock.now();
  const at = input.at && Instant.isAfter(input.at, now) ? input.at : now;
  const checked = await warningsOf(ctx, row, { at });
  const current = (await versionsOf(ctx, row.id)).find(item => item.id === row.currentVersionId)!;
  const asks = await asksOf(ctx, row.id);
  return {
    at,
    addressed: checked.addressed,
    warnings: checked.warnings,
    reviewRequired: space.kind !== 'representatives_board' && reviewRequired({ priority: current.priority, issuerReviewsAll: issuer.reviewAll || space.kind === 'welcome', confirmationRequired: asks.confirmationRequired, commonArea: asks.commonArea, showsChildren: current.showsChildren }),
    approved: space.kind === 'representatives_board' || !awaitingApproval({ ...row, priority: current.priority }, issuer, asks, current.showsChildren, space.kind === 'welcome'),
  };
});

/** One line of the planning page. */
export interface PlanningItem {
  readonly id: Id;
  readonly title: string;
  readonly issuer: string;
  readonly space: { readonly id: Id; readonly name: string; readonly builtIn: boolean };
  readonly lifecycle: Lifecycle;
  readonly priority: Priority;
  /** When it publishes or published. */
  readonly at: Instant | null;
  readonly day: LocalDate | null;
  readonly expiresAt: Instant | null;
  readonly audienceVersion: Id | null;
  /** Another item of this list addresses the same Audience in the same Space that day. */
  readonly collision: boolean;
}

export interface PlanningView {
  readonly from: LocalDate;
  readonly to: LocalDate;
  readonly items: readonly PlanningItem[];
}

const PLANNING_BEFORE = 14;
const PLANNING_AFTER = 45;

/** What the actor speaks for in a window: in review (any date), scheduled, published or expiring in it. */
export const planning = defineQuery('intranet.planning', async (ctx, input: { from?: LocalDate | null; to?: LocalDate | null }): Promise<PlanningView> => {
  const today = intranetToday(ctx);
  const from = input.from ?? LocalDate.addDays(today, -PLANNING_BEFORE);
  const to = input.to ?? LocalDate.addDays(today, PLANNING_AFTER);
  if (from > to) throw refuse('invalid_input', 'invalid_planning_window', ['to']);
  const start = Instant.startOfDay(from, TimeZone.utc);
  const end = Instant.startOfDay(LocalDate.addDays(to, 1), TimeZone.utc);
  const within = (at: Instant | null) => at !== null && !Instant.isBefore(at, start) && Instant.isBefore(at, end);
  const rows = await ctx.tx.select().from(intranetPublication).where(and(
    eq(intranetPublication.organizationId, ctx.organization.id),
    eq(intranetPublication.kind, 'announcement'),
    ne(intranetPublication.lifecycle, 'archived'),
    or(eq(intranetPublication.lifecycle, 'in_review'), isNotNull(intranetPublication.scheduledAt), isNotNull(intranetPublication.publishedAt), isNotNull(intranetPublication.expiresAt)),
  ));
  const spaceRows = await ctx.tx.select().from(intranetSpace).where(eq(intranetSpace.organizationId, ctx.organization.id));
  const spaces = new Map(spaceRows.map(row => [row.id, row]));
  const issuerRows = await ctx.tx.select().from(intranetIssuer).where(eq(intranetIssuer.organizationId, ctx.organization.id));
  const kept: PublicationRow[] = [];
  for (const row of rows) {
    const at = row.scheduledAt ?? row.publishedAt;
    const shown = row.lifecycle === 'in_review' || within(at) || (row.lifecycle === 'published' && within(row.expiresAt));
    const space = spaces.get(row.spaceId);
    const issuer = issuerRows.find(item => item.id === row.issuerId);
    if (!shown || !space || !issuer) continue;
    if (await authorityOver(ctx, space, issuer) !== null) kept.push(row);
  }
  const versionIds = kept.map(row => row.currentVersionId!);
  const versions = versionIds.length > 0
    ? await ctx.tx.select().from(intranetPublicationVersion).where(and(eq(intranetPublicationVersion.organizationId, ctx.organization.id), inArray(intranetPublicationVersion.id, versionIds)))
    : [];
  const variants = await variantsOf(ctx, versionIds);
  const dayKey = (row: PublicationRow) => {
    const at = row.scheduledAt ?? row.publishedAt;
    return at === null ? null : `${row.spaceId}|${row.audienceVersionId ?? '-'}|${dayOf(at, TimeZone.utc)}`;
  };
  const counts = new Map<string, number>();
  for (const row of kept) {
    const key = dayKey(row);
    if (key) counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  const items = kept.map((row): PlanningItem => {
    const version = versions.find(item => item.id === row.currentVersionId);
    const variant = pickVariant(variants.get(row.currentVersionId!) ?? [], { locale: null, authoritative: version?.authoritativeLocale ?? 'pt-br' });
    const space = spaces.get(row.spaceId)!;
    const key = dayKey(row);
    return {
      id: row.id,
      title: variant?.variant.title ?? '',
      issuer: issuerRows.find(item => item.id === row.issuerId)?.name ?? '',
      space: { id: space.id, name: space.name, builtIn: space.kind === 'company' },
      lifecycle: row.lifecycle,
      priority: version?.priority ?? row.priority,
      at: row.scheduledAt ?? row.publishedAt,
      day: row.scheduledAt || row.publishedAt ? dayOf((row.scheduledAt ?? row.publishedAt)!, TimeZone.utc) : null,
      expiresAt: row.expiresAt,
      audienceVersion: version?.audienceVersionId ?? row.audienceVersionId,
      collision: key !== null && (counts.get(key) ?? 0) > 1,
    };
  });
  items.sort((a, b) => (a.at ?? '').localeCompare(b.at ?? '') || a.id.localeCompare(b.id));
  return { from, to, items };
});

/**
 * The server half of the one visibility rule: it gathers, for a subject Person, the facts
 * `domain/visibility.ts` decides on, and gives the rule's two forms.
 *
 * - `readerOf(ctx)` / `subjectOf(ctx, personId)`: the subject (the actor's linked Person, or anyone,
 *   for a notification's recipients), with their Actor Stage and Relationship Kinds today.
 * - `openSpaces(ctx, subject)`: the Spaces the subject may read (steps 1 to 3).
 * - `visibleTo(ctx, subject, { official })`: the condition on `intranet_publication` for a list or
 *   a count (steps 1 to 6 in SQL, the Audiences matched in memory, one call per distinct version).
 * - `canSee(ctx, subject, row, { official })`: the same rule for one Publication.
 *
 * Every list also passes its rows through `decideVisibility`, so the SQL only narrows and the pure
 * rule decides. A lint-free convention, not a lint rule yet: nothing outside this group reads
 * `intranet_publication` for a reader.
 */
import { type SQL, and, eq, gt, inArray, isNull, lte, notExists, or, sql } from 'drizzle-orm';
import { linkedPersonOf } from '../../../kernel/access';
import { audienceMatches } from '../../../kernel/audience';
import type { OperationContext } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import { people, relationshipFacts } from '../../../kernel/people-port';
import { Instant, LocalDate } from '../../../kernel/time';
import { intranetSpace } from '../spaces/schema';
import { eligibleForCommunity, membershipOf } from '../spaces/membership';
import {
  OFFICIAL_ARCHIVE_MONTHS, type SpaceFacts, type Viewer, type ViewerStage, type Visibility, decideVisibility, spaceOpen,
} from './domain/visibility';
import { INTRANET_MODERATE, intranetToday } from './kinds';
import { intranetPublication } from './schema';
import { holdsRequest } from '../announcements/mine';
import { boardRestriction, boardRestrictionQuery } from '../spaces/board-removal';

export type SpaceRow = typeof intranetSpace.$inferSelect;
export type PublicationRow = typeof intranetPublication.$inferSelect;

/** The subject of a read, with what the rule needs about them today. */
export interface Subject {
  readonly personId: Id | null;
  readonly viewer: Viewer;
  readonly on: LocalDate;
  readonly now: Instant;
  /** Holds `huvela.intranet.moderate`: reads held and hidden items, flagged. */
  readonly moderator: boolean;
  /** Audience versions already matched for this subject, by version id. */
  readonly matched: Map<Id, boolean>;
}

async function stageOf(ctx: OperationContext, personId: Id, on: LocalDate, kinds: readonly string[]): Promise<ViewerStage> {
  if (kinds.length > 0) return 'worker';
  const history = await people(ctx).relationshipHistory(ctx, { personId });
  return history.length > 0 && history.every(item => LocalDate.isAfter(item.start, on)) ? 'pre_hire' : 'former';
}

/** The subject a Person is today: their Actor Stage and the Relationship Kinds in force. */
export async function subjectOf(ctx: OperationContext, personId: Id | null, options: { readonly moderator?: boolean } = {}): Promise<Subject> {
  const on = intranetToday(ctx);
  const now = ctx.clock.now();
  if (personId === null) return { personId, viewer: { stage: 'unlinked', kinds: [] }, on, now, moderator: false, matched: new Map() };
  const facts = await relationshipFacts(ctx, { on, personIds: [personId] });
  const kinds = [...new Set(facts.map(item => item.kind))].sort();
  return { personId, viewer: { stage: await stageOf(ctx, personId, on, kinds), kinds }, on, now, moderator: options.moderator ?? false, matched: new Map() };
}

/** The actor's linked Person as the subject. */
export async function readerOf(ctx: OperationContext): Promise<Subject> {
  return subjectOf(ctx, await linkedPersonOf(ctx), { moderator: ctx.can(INTRANET_MODERATE) });
}

/** Whether an Audience version matches the subject today, once per version. */
export async function matches(ctx: OperationContext, subject: Subject, version: Id): Promise<boolean> {
  const known = subject.matched.get(version);
  if (known !== undefined) return known;
  const result = subject.personId === null ? false : await audienceMatches(ctx, { version, on: subject.on, personId: subject.personId });
  subject.matched.set(version, result);
  return result;
}

/** A Space as the rule sees it for the subject. */
export async function spaceFacts(ctx: OperationContext, subject: Subject, space: SpaceRow): Promise<SpaceFacts> {
  if (space.kind === 'community') {
    const eligible = subject.personId !== null && await eligibleForCommunity(ctx, space, subject.personId);
    const member = eligible && (space.joinMode === 'open' || (await membershipOf(ctx, space.id, subject.personId!))?.state === 'member');
    return { kind: space.kind, member };
  }
  const member = space.kind === 'company' ? false : space.audienceVersionId !== null && await matches(ctx, subject, space.audienceVersionId);
  return { kind: space.kind, member };
}

/** The Spaces the subject may read (steps 1 to 3 of the rule), by id. */
export async function openSpaces(ctx: OperationContext, subject: Subject): Promise<Map<Id, SpaceRow>> {
  const open = new Map<Id, SpaceRow>();
  if (subject.viewer.stage === 'unlinked' || subject.viewer.stage === 'former') return open;
  const rows = await ctx.tx.select().from(intranetSpace).where(eq(intranetSpace.organizationId, ctx.organization.id));
  for (const row of rows) {
    if (row.kind === 'welcome' && subject.viewer.stage === 'worker') {
      const [published] = await ctx.tx.select({ id: intranetPublication.id }).from(intranetPublication).where(and(
        eq(intranetPublication.organizationId, ctx.organization.id), eq(intranetPublication.spaceId, row.id), eq(intranetPublication.lifecycle, 'published'),
      )).limit(1);
      if (!published) continue;
    }
    if (spaceOpen(subject.viewer, await spaceFacts(ctx, subject, row)) === null) open.set(row.id, row);
  }
  return open;
}

/** The instant before which an expired announcement has left the Official archive, a day early so the SQL only narrows. */
function archiveCutoff(now: Instant): Instant {
  const date = LocalDate.addDays(LocalDate.addMonths(LocalDate.parse(now.slice(0, 10)), -OFFICIAL_ARCHIVE_MONTHS), -1);
  return Instant.parse(`${date}${now.slice(10)}`);
}

/**
 * The condition, on `intranet_publication`, that holds for the Publications the subject may see:
 * steps 1 to 6 of the rule, narrowed in SQL. `official` keeps the Official archive.
 */
export async function visibleTo(ctx: OperationContext, subject: Subject, options: { readonly official?: boolean; readonly spaces?: ReadonlyMap<Id, SpaceRow> } = {}): Promise<SQL> {
  const spaces = options.spaces ?? await openSpaces(ctx, subject);
  if (spaces.size === 0) return sql`false`;
  const spaceIds = [...spaces.keys()];
  const lifecycle = and(
    eq(intranetPublication.organizationId, ctx.organization.id),
    inArray(intranetPublication.spaceId, spaceIds),
    eq(intranetPublication.lifecycle, 'published'),
    lte(intranetPublication.publishedAt, subject.now),
    or(isNull(intranetPublication.expiresAt), gt(intranetPublication.expiresAt, options.official ? archiveCutoff(subject.now) : subject.now)),
  )!;
  const moderation = subject.moderator
    ? sql`true`
    : subject.personId === null
      ? eq(intranetPublication.moderationState, 'clear')
      : or(eq(intranetPublication.moderationState, 'clear'), eq(intranetPublication.authorPersonId, subject.personId))!;
  const versions = await ctx.tx.selectDistinct({ id: intranetPublication.audienceVersionId }).from(intranetPublication).where(lifecycle);
  const addressed: Id[] = [];
  for (const { id } of versions) {
    if (id !== null && await matches(ctx, subject, id)) addressed.push(id);
  }
  const audience = addressed.length > 0
    ? or(isNull(intranetPublication.audienceVersionId), inArray(intranetPublication.audienceVersionId, addressed))!
    : isNull(intranetPublication.audienceVersionId);
  return and(lifecycle, moderation, audience, notExists(boardRestrictionQuery(ctx)))!;
}

/** The rule for one Publication. */
export async function canSee(ctx: OperationContext, subject: Subject, row: PublicationRow, options: { readonly official?: boolean; readonly space?: SpaceRow } = {}): Promise<Visibility> {
  const space = options.space ?? (await ctx.tx.select().from(intranetSpace).where(and(eq(intranetSpace.organizationId, ctx.organization.id), eq(intranetSpace.id, row.spaceId))))[0];
  if (!space) return { visible: false, reason: 'space' };
  if (space.kind === 'representatives_board' && await boardRestriction(ctx, row.id, row.publishedVersionId)) return { visible: false, reason: 'moderation' };
  if (space.kind === 'welcome' && (row.kind !== 'announcement' || row.moderationState !== 'clear')) return { visible: false, reason: 'space' };
  const addressed = row.audienceVersionId === null || await matches(ctx, subject, row.audienceVersionId);
  // A worker asked to confirm a version keeps reading it after leaving the Audience.
  const confirmationHeld = !addressed && subject.viewer.stage === 'worker' && await holdsRequest(ctx, subject.personId, row.id);
  return decideVisibility({
    viewer: subject.viewer,
    space: await spaceFacts(ctx, subject, space),
    publication: { lifecycle: row.lifecycle, moderation: row.moderationState, publishedAt: row.publishedAt, expiresAt: row.expiresAt, addressed, confirmationHeld },
    authorOrModerator: subject.moderator || (subject.personId !== null && row.authorPersonId === subject.personId),
    official: options.official ?? false,
    now: subject.now,
  });
}

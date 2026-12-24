/**
 * The feed (ADR 0141): deterministic, with no ranking model.
 *
 * `feed(ctx, { tab, spaceId?, kind?, cursor?, locale? })`, in the decided order:
 * 1. the reader's pending Read Confirmation Requests by due date, at most three, then the number
 *    of the others, which "My confirmations" lists (first page, without a Space filter);
 * 2. active pins, at most three per Space, on the first page only;
 * 3. everything else by publication instant, then id, newest first, with a keyset cursor.
 *
 * Tabs: `all` (the Company Space and the reader's Rule-bound Spaces), `official` (announcements
 * addressed to the reader from any Space, with the archive of those expired in the last 24 months),
 * `spaces` (the reader's Spaces other than the Company Space). Every row passes the one visibility
 * rule. Comments never reorder; there is no per-post read state.
 *
 * Home: `importantCard` (important announcements pinned or published in the last 14 days, three at
 * most) and `latestOfficial` (three). Every card carries the reader's own request, so that it
 * shows the notice before the announcement is opened.
 */
import { and, desc, eq, gt, gte, inArray, lt, or, sql } from 'drizzle-orm';
import { type OperationContext, defineQuery } from '../../../kernel/http';
import { Id } from '../../../kernel/ids';
import { Duration } from '../../../kernel/quantities';
import { Instant } from '../../../kernel/time';
import { type PublicationCard, cardsOf } from '../publications/reads';
import { MAX_PINS_PER_SPACE, pinActive } from '../publications/domain/timing';
import type { PublicationKind } from '../publications/domain/model';
import { notFound, refuse } from '../publications/errors';
import { intranetPublication } from '../publications/schema';
import { type PublicationRow, type SpaceRow, type Subject, canSee, openSpaces, readerOf, visibleTo } from '../publications/visibility';
import { pendingOf } from '../announcements/mine';
import { type FeedEntryCard, feedHighlights, projectedEntries } from './entries';
import type { FeedHighlight } from './ports';
import { boardRemovalNotices } from '../spaces/board-removal';

export const FEED_TABS = ['all', 'official', 'spaces'] as const;
export type FeedTab = (typeof FEED_TABS)[number];

export const FEED_PAGE_SIZE = 20;

/** How many pending confirmations the feed shows before "N more". */
export const FEED_CONFIRMATIONS = 3;

export interface FeedInput {
  readonly tab?: FeedTab | null;
  readonly spaceId?: Id | null;
  readonly kind?: PublicationKind | null;
  /** The `next` of the previous page. */
  readonly cursor?: string | null;
  /** The reader's interface language, for the variant. */
  readonly locale?: string | null;
}

export interface FeedPage {
  readonly tab: FeedTab;
  /** Pending Read Confirmation Requests come first, by due date, three at most. */
  readonly confirmations: readonly PublicationCard[];
  /** How many more are pending, listed under "My confirmations". */
  readonly moreConfirmations: number;
  /** Active pins, on the first page only. */
  readonly pins: readonly PublicationCard[];
  readonly items: readonly PublicationCard[];
  readonly entries: readonly FeedEntryCard[];
  readonly highlights: readonly FeedHighlight[];
  readonly boardRemovals: readonly { id: Id; reason: string; version: number }[];
  /** The cursor of the next page, or `null` at the end. */
  readonly next: string | null;
  /** The Spaces this tab reads, for the filter. */
  readonly spaces: readonly { readonly id: Id; readonly name: string; readonly builtIn: boolean }[];
}

function encodeCursor(row: { publishedAt: Instant | null; id: Id }): string {
  return Buffer.from(`${row.publishedAt}|${row.id}`, 'utf8').toString('base64url');
}

function decodeCursor(cursor: string): { publishedAt: Instant; id: Id } {
  const [at, id] = Buffer.from(cursor, 'base64url').toString('utf8').split('|');
  try {
    return { publishedAt: Instant.parse(at ?? ''), id: Id.schema.parse(id) };
  }
  catch {
    throw refuse('invalid_input', 'invalid_cursor', ['cursor']);
  }
}

/** The Spaces a tab reads. */
function tabSpaces(tab: FeedTab, open: ReadonlyMap<Id, SpaceRow>, spaceId: Id | null): Map<Id, SpaceRow> {
  if (spaceId) {
    const space = open.get(spaceId);
    if (!space) throw notFound('space');
    return new Map([[space.id, space]]);
  }
  const kept = [...open.values()].filter(space => (tab === 'spaces' ? space.kind !== 'company' : true) && (tab === 'official' || space.state !== 'archived'));
  return new Map(kept.map(space => [space.id, space]));
}

/** Rows that pass the pure rule after the SQL narrowed them, with the archive flag. */
async function decided(ctx: OperationContext, subject: Subject, rows: readonly PublicationRow[], spaces: ReadonlyMap<Id, SpaceRow>, official: boolean): Promise<(PublicationRow & { archived: boolean })[]> {
  const kept: (PublicationRow & { archived: boolean })[] = [];
  for (const row of rows) {
    const visibility = await canSee(ctx, subject, row, { official, space: spaces.get(row.spaceId) });
    if (visibility.visible) kept.push({ ...row, archived: visibility.archived });
  }
  return kept;
}

export const feed = defineQuery('intranet.feed', async (ctx, input: FeedInput): Promise<FeedPage> => {
  const tab = input.tab ?? 'all';
  const subject = await readerOf(ctx);
  const open = await openSpaces(ctx, subject);
  const spaces = tabSpaces(tab, open, input.spaceId ?? null);
  const official = tab === 'official';
  const kind = official ? 'announcement' : input.kind ?? null;
  const visible = await visibleTo(ctx, subject, { official, spaces });
  const base = and(visible, kind ? eq(intranetPublication.kind, kind) : sql`true`)!;
  const now = subject.now;
  const locale = input.locale ?? null;

  const firstPage = !input.cursor;
  // Pins are worked out on every page, so that the chronological list never repeats them; they
  // are shown on the first page only.
  const pins: (PublicationRow & { archived: boolean })[] = [];
  if (!official) {
    const pinned = await ctx.tx.select().from(intranetPublication)
      .where(and(base, gt(intranetPublication.pinnedUntil, now)))
      .orderBy(desc(intranetPublication.publishedAt), desc(intranetPublication.id));
    const perSpace = new Map<Id, number>();
    for (const row of await decided(ctx, subject, pinned, spaces, false)) {
      const count = perSpace.get(row.spaceId) ?? 0;
      if (!pinActive(row.pinnedUntil, now) || count >= MAX_PINS_PER_SPACE) continue;
      perSpace.set(row.spaceId, count + 1);
      pins.push(row);
    }
  }
  const pinnedIds = pins.map(row => row.id);
  const after = input.cursor ? decodeCursor(input.cursor) : null;
  const rows = await ctx.tx.select().from(intranetPublication).where(and(
    base,
    pinnedIds.length > 0 ? sql`not ${inArray(intranetPublication.id, pinnedIds)}` : sql`true`,
    after ? or(lt(intranetPublication.publishedAt, after.publishedAt), and(eq(intranetPublication.publishedAt, after.publishedAt), lt(intranetPublication.id, after.id))) : sql`true`,
  )).orderBy(desc(intranetPublication.publishedAt), desc(intranetPublication.id)).limit(FEED_PAGE_SIZE + 1);
  const includeSources = tab === 'all' && !input.spaceId && !input.kind && subject.viewer.stage === 'worker';
  const entries = includeSources ? await projectedEntries(ctx, subject, after, FEED_PAGE_SIZE + 1) : [];
  const merged = [
    ...rows.map(row => ({ row, entry: null, id: row.id, publishedAt: row.publishedAt! })),
    ...entries.map(entry => ({ row: null, entry, id: entry.id, publishedAt: entry.publishedAt })),
  ].sort((a, b) => Instant.compare(b.publishedAt, a.publishedAt) || b.id.localeCompare(a.id));
  const page = merged.slice(0, FEED_PAGE_SIZE);
  const items = await decided(ctx, subject, page.flatMap(item => item.row ? [item.row] : []), spaces, official);
  const reader = { locale, spaces, readerPersonId: subject.personId };
  const asked = firstPage && !input.spaceId ? await pendingConfirmations(ctx, subject, open) : [];
  return {
    tab,
    confirmations: await cardsOf(ctx, asked.slice(0, FEED_CONFIRMATIONS), { ...reader, spaces: open }),
    moreConfirmations: Math.max(asked.length - FEED_CONFIRMATIONS, 0),
    pins: firstPage ? await cardsOf(ctx, pins, reader) : [],
    items: await cardsOf(ctx, items, reader),
    entries: page.flatMap(item => item.entry ? [item.entry] : []),
    highlights: includeSources && firstPage ? await feedHighlights(ctx) : [],
    boardRemovals: firstPage && input.spaceId && spaces.get(input.spaceId)?.kind === 'representatives_board' ? await boardRemovalNotices(ctx, input.spaceId) : [],
    next: merged.length > FEED_PAGE_SIZE ? encodeCursor(page.at(-1)!) : null,
    spaces: [...tabSpaces(tab, open, null).values()].map(space => ({ id: space.id, name: space.name, builtIn: space.kind === 'company' })),
  };
});

/** The reader's pending requests' announcements they may see, by due date. */
async function pendingConfirmations(ctx: OperationContext, subject: Subject, spaces: ReadonlyMap<Id, SpaceRow>): Promise<(PublicationRow & { archived: boolean })[]> {
  const pending = await pendingOf(ctx, subject.personId);
  if (pending.length === 0) return [];
  const rows = await ctx.tx.select().from(intranetPublication)
    .where(and(eq(intranetPublication.organizationId, ctx.organization.id), inArray(intranetPublication.id, pending.map(item => item.publicationId))));
  const ordered = pending.map(item => rows.find(row => row.id === item.publicationId)).filter((row): row is PublicationRow => row !== undefined);
  return decided(ctx, subject, ordered, spaces, false);
}

const BANNER_DAYS = 14;
const HOME_ITEMS = 3;

/** The Home banner's data: important announcements the reader sees, pinned or recent. */
export const importantCard = defineQuery('intranet.importantCard', async (ctx, input: { locale?: string | null }): Promise<{ readonly items: readonly PublicationCard[] }> => {
  const subject = await readerOf(ctx);
  const spaces = await openSpaces(ctx, subject);
  const since = Instant.minus(subject.now, Duration.hours(BANNER_DAYS * 24));
  const rows = await ctx.tx.select().from(intranetPublication).where(and(
    await visibleTo(ctx, subject, { spaces }),
    eq(intranetPublication.priority, 'important'),
    or(gt(intranetPublication.pinnedUntil, subject.now), gte(intranetPublication.publishedAt, since)),
  )).orderBy(desc(intranetPublication.publishedAt), desc(intranetPublication.id)).limit(HOME_ITEMS * 2);
  const kept = (await decided(ctx, subject, rows, spaces, false)).slice(0, HOME_ITEMS);
  return { items: await cardsOf(ctx, kept, { locale: input.locale ?? null, spaces, readerPersonId: subject.personId }) };
});

/** The Home card "Latest official": the three newest announcements the reader sees. */
export const latestOfficial = defineQuery('intranet.latestOfficial', async (ctx, input: { locale?: string | null }): Promise<{ readonly items: readonly PublicationCard[] }> => {
  const subject = await readerOf(ctx);
  const spaces = await openSpaces(ctx, subject);
  const rows = await ctx.tx.select().from(intranetPublication)
    .where(and(await visibleTo(ctx, subject, { spaces }), eq(intranetPublication.kind, 'announcement')))
    .orderBy(desc(intranetPublication.publishedAt), desc(intranetPublication.id)).limit(HOME_ITEMS * 2);
  const kept = (await decided(ctx, subject, rows, spaces, false)).slice(0, HOME_ITEMS);
  return { items: await cardsOf(ctx, kept, { locale: input.locale ?? null, spaces, readerPersonId: subject.personId }) };
});

/** Whether the reader has anything on the intranet at all, for Home's `visible`. */
export const hasSpaces = defineQuery('intranet.hasSpaces', async (ctx, _input: Record<string, never>): Promise<boolean> =>
  (await openSpaces(ctx, await readerOf(ctx))).size > 0,
);

/**
 * Operation group `feed` of the `intranet` area, server side (ADR 0141), re-exported by the area's
 * entry point.
 *
 * - `feed(ctx, { tab, spaceId?, kind?, cursor?, locale? })`: the decided order (pending Read
 *   Confirmation Requests, read from the `announcements` group; active pins, three per Space,
 *   on the first page; then newest first with a keyset cursor), tabs `all`, `official` (with the
 *   24-month archive) and `spaces`, every row through the one visibility rule.
 * - For Home: `importantCard` (the important banner) and `latestOfficial` ("Latest official").
 *
 * Feed Entries are reference-only projections rendered under the source's current visibility.
 */
export { FEED_PAGE_SIZE, FEED_TABS, feed, hasSpaces, importantCard, latestOfficial } from './feed';
export type { FeedInput, FeedPage, FeedTab } from './feed';
export { rebuildFeedEntries, recordFeedEntry, registerFeedEntryKind, registerFeedHighlights, withdrawFeedEntry } from './entries';
export type { FeedEntryKind, FeedEntrySource } from './ports';
export * as feedInputs from './inputs';

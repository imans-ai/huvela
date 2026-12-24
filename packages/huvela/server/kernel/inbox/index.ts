/**
 * Server entry point of the `inbox` kernel module: the Inbox, everything that waits for the current
 * person (ADR 0007): approval steps, Tasks, Acceptances, and what areas add
 * through registered sources, among them Inbox Acknowledgements.
 *
 * The module's only public surface (ADR 0010):
 *
 * - `inbox(ctx, { kind?, after?, limit? })`: one page of the items, each with its kind, its source,
 *   what it is, who it is about, its due state and where it is acted on, plus the counts by kind and
 *   the sources that failed (`unavailable`). Send the page's `next` as `after` for the following page.
 *   Each item carries its `urgency` (overdue, today, this week, later), read on the page's `today`.
 * - `inboxHistory(ctx, { kind?, after?, limit? })`: what the current person already decided,
 *   completed, accepted or saw, newest first, one page at a time, with its `outcome` and when.
 * - `inboxCount(ctx, {})`: the counts behind the navigation badge.
 * - `markSeen(ctx, { id })`: the current person saw one of their Inbox Acknowledgements; its source
 *   records it and the item leaves their Inbox only.
 * - `registerInboxSource({ key, kind, permission?, pending, count, acknowledge?, history? })`, from an area's
 *   composition file: its items join the Inbox, rendered on the client by the renderer registered for
 *   `key` (`app/kernel/inbox`) or the default row.
 * - `requestAcknowledgement(ctx, { key, subject, recipients, title | titleKey, params?, link? })`,
 *   inside an area's own command: asks each Person to see something, through the Inbox's own
 *   acknowledgement source; `inbox.acknowledgement.seen.v1` says when one did.
 * - The Home card `inbox.pending`, registered by `registerInbox`.
 *
 * Hidden: merging the sources' "pending for me" and history reads, the urgency groups, the access re-check per source, ordering by
 * due state, keyset paging across sources, the savepoint that keeps a failing source from breaking
 * the rest, and the steps a Substitute stands in for (the approvals module names them).
 *
 * Not offered: Notifications (reading one completes nothing), or any way to act on an item other
 * than through its owner.
 */
export { DUE_STATES, INBOX_KINDS, SOURCE_KINDS } from './domain/order';
export { URGENCIES } from './domain/urgency';
export type { Urgency } from './domain/urgency';
export type { DueState, InboxKind, SourceKind } from './domain/order';
export type { Position as InboxPosition } from './domain/order';
export { ACCEPTANCES_PAGE, INBOX_PAGE, inbox, inboxCount, markSeen } from './reads';
export type { ApprovalDetail, InboxBadge, InboxCounts, InboxInput, InboxItem, InboxPage, TaskDetail } from './reads';
export { inboxHistory } from './history';
export type { InboxHistoryInput, InboxHistoryItem, InboxHistoryPage } from './history';
export { HISTORY_OUTCOMES, registerInboxSource } from './sources';
export type {
  HistoryOutcome, InboxParams, InboxParty, InboxSource, InboxSourceHistoryItem, InboxSourceHistoryPage, InboxSourceItem, InboxSourcePage,
} from './sources';
export { ACKNOWLEDGEMENTS_SOURCE, acknowledgementKind, acknowledgementSeen, requestAcknowledgement } from './acknowledgements';
export type { RequestAcknowledgementInput, RequestedAcknowledgements } from './acknowledgements';
export { inboxCard, registerInbox } from './registration';
export * as inboxInputs from './inputs';

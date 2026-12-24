/**
 * Client entry point of the `inbox` kernel module (ADR 0007). Never imports `server/` (ADR 0010);
 * the response types in `./forms` mirror the routes under `/api/huvela/ui/inbox/`.
 *
 * - Reads: `useInbox(kind, after, limit?)` (one page, each item with its `urgency`, the counts by
 *   kind, the sources that failed and the day it was read on) and `useInboxHistory(kind, after)`
 *   (what the viewer already acted on, newest first).
 * - Commands: `useMarkSeen()` ("seen" on an Inbox Acknowledgement) and `useInboxApprover()` (approval
 *   with no input, each item through its owner's decision route, for the bulk bar and the phone).
 * - The split view's state: `useInboxSelection(list)` (`?tab=`, `?kind=` and `?item=`, the keyboard
 *   cursor, the bulk selection with the reasons of refusals, and movement through the list), over
 *   the pure rules `groupByUrgency`, `urgencyOf`, `nextItem`, `bulkSummary` (`./split`).
 * - Components: `InboxRow` and `InboxHistoryRow` (the list's rows), `InboxItemPane` (the reading pane:
 *   the owner's pane from the registry, else `InboxDefaultPane`), `InboxHistoryPane`, `InboxFocus`
 *   (one item at a time, on a phone) and the Home card `inbox.pending`.
 * - Renderers: an owner registers, from its own client entry, how its items are drawn and approved:
 *   `inboxRenderers.register({ source, pane?, bulkApprovable?, approval? })` (`./renderers`).
 * - The navigation badge: `badge.ts` and the plugin `app/plugins/huvela-inbox-badge.client.ts`; a
 *   screen that acts on an item calls `inboxChanged()` so the count is read again.
 * - Words: `itemTitle`, `itemContext`, `actionLabel`, `dueText`, `dueColor`, `badgeText`, and the
 *   icons of kinds, groups and outcomes.
 */
import { defineHomeCard } from '../screens';
import InboxCard from './InboxCard.vue';

export { INBOX_PAGE_SIZE, INBOX_SPLIT_SIZE, useInbox, useInboxApprover, useInboxHistory, useMarkSeen } from './queries';
export type { InboxApprover } from './queries';
export { createInboxRendererRegistry, inboxRenderers } from './renderers';
export type { InboxApproval, InboxRenderer, InboxRendererRegistry } from './renderers';
export {
  DUE_STATES, HISTORY_OUTCOMES, INBOX_KINDS, KIND_ICONS, OUTCOME_LOOK, URGENCIES, URGENCY_ICONS, actionLabel, badgeText, dueColor, dueText, itemContext,
  itemTitle,
} from './forms';
export type {
  ApprovalDetail, DueState, HistoryOutcome, InboxBadge, InboxCardData, InboxCounts, InboxHistoryItem, InboxHistoryPage, InboxItem, InboxKind, InboxPage,
  InboxParams, InboxParty, SourceKind, TaskDetail, Urgency,
} from './forms';
export { INBOX_TABS, bulkSummary, groupByUrgency, nextItem, parseItemParam, parseKindParam, parseTabParam, urgencyOf } from './split';
export type { BulkResult, BulkSummary, InboxTab, Movement, UrgencyGroup } from './split';
export { useInboxSelection } from './selection';
export type { InboxSelection } from './selection';
export { BADGE_REFRESH_MS, INBOX_NAV_ITEM, inboxChanged, onInboxChanged, setNavBadge } from './badge';
export { default as InboxRow } from './InboxRow.vue';
export { default as InboxHistoryRow } from './InboxHistoryRow.vue';
export { default as InboxItemPane } from './InboxItemPane.vue';
export { default as InboxHistoryPane } from './InboxHistoryPane.vue';
export { default as InboxFocus } from './InboxFocus.vue';

export const homeCards = [defineHomeCard({ id: 'inbox.pending', component: InboxCard })];

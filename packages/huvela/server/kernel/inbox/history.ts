/**
 * The Inbox's history: what the current person already decided, completed, accepted or saw, newest
 * first, one page at a time, from the same sources as what waits (the approval steps they decided,
 * the Tasks they completed, the Acceptances they gave, the Inbox Acknowledgements they saw, and
 * what a registered source says through its `history`). The same access re-check per source
 * applies; a source that fails is left out and named in `unavailable`.
 *
 * Paging is keyset on (when, id): each source is asked for its newest items up to the cursor's
 * instant, every item at the last instant it returns included, so merging the sources and taking
 * one page after the cursor never skips or repeats an item.
 */
import { decidedApprovals } from '../approvals';
import { myAcceptances } from '../documents';
import { HuvelaError } from '../errors';
import { type OperationContext, defineQuery } from '../http';
import { completedTasks } from '../tasks';
import { Instant } from '../time';
import { decodeHistoryCursor, historyPageOf } from './domain/history';
import type { InboxKind } from './domain/order';
import { ACCEPTANCES_PAGE, DEFAULT_PAGE_SIZE, ITEM_ID, MAX_PAGE_SIZE, mayRead } from './reads';
import { BUILT_SOURCES, type HistoryOutcome, type InboxParams, type InboxParty, type InboxSource, type InboxSourceHistoryItem, readSource, registeredSources } from './sources';

/** One item the viewer already acted on. */
export interface InboxHistoryItem {
  /** `<kind>:<owner id>` for the built owners, `<source key>:<owner id>` for a registered source. */
  readonly id: string;
  readonly kind: InboxKind;
  readonly source: string;
  /** The owner's id of what was decided: the decision, the Task, the acceptance request, a source's own id. */
  readonly sourceId: string;
  readonly title: string | null;
  readonly titleKey: string | null;
  readonly params: InboxParams | null;
  readonly documentType: string | null;
  readonly party: InboxParty | null;
  /** The approver the viewer decided for, as their Substitute. */
  readonly onBehalfOf: string | null;
  /** When the viewer acted, as an ISO instant. */
  readonly decidedAt: string;
  readonly outcome: HistoryOutcome;
  /** Where the record is shown: the case, the Task, the Acceptances page, the owner's page. */
  readonly link: string | null;
}

export interface InboxHistoryPage {
  readonly items: readonly InboxHistoryItem[];
  /** The cursor of the next page, or `null` on the last one. */
  readonly next: string | null;
  /** The keys of the sources that failed and are left out of this answer. */
  readonly unavailable: readonly string[];
}

export interface InboxHistoryInput {
  readonly kind?: InboxKind | null;
  readonly after?: string | null;
  readonly limit?: number | null;
}

const BLANK = { title: null, titleKey: null, params: null, documentType: null, party: null, onBehalfOf: null } as const;

function invalidCursor(): HuvelaError {
  return new HuvelaError('invalid_input', {
    i18nKey: 'huvela.inbox.errors.cursor_invalid',
    message: 'inbox: cursor_invalid',
    details: { rule: 'inbox.cursor_invalid', issues: [{ path: ['after'], code: 'cursor_invalid', message: 'huvela.inbox.errors.cursor_invalid' }] },
  });
}

function fromSourceHistory(source: InboxSource, item: InboxSourceHistoryItem): InboxHistoryItem {
  if (!ITEM_ID.test(item.id)) throw new TypeError(`The Inbox source ${source.key} gave a history item id that is not [\\w.:-]{1,200}`);
  if (!item.title && !item.titleKey) throw new TypeError(`The Inbox source ${source.key} gave a history item without a title or a title key`);
  return {
    ...BLANK,
    id: `${source.key}:${item.id}`,
    kind: source.kind,
    source: source.key,
    sourceId: item.id,
    title: item.title ?? null,
    titleKey: item.titleKey ?? null,
    params: item.params ?? null,
    party: item.party ?? null,
    decidedAt: item.decidedAt,
    outcome: item.outcome,
    link: item.link ?? null,
  };
}

/**
 * What the current person already acted on, newest first; one page at a time (send the page's
 * `next` as `after` for the following one), optionally of one kind.
 */
export const inboxHistory = defineQuery('inbox.history', async (ctx: OperationContext, input: InboxHistoryInput): Promise<InboxHistoryPage> => {
  const after = input.after ? decodeHistoryCursor(input.after) : null;
  if (input.after && after === null) throw invalidCursor();
  const limit = Math.min(Math.max(input.limit ?? DEFAULT_PAGE_SIZE, 1), MAX_PAGE_SIZE);
  const kind = input.kind ?? null;
  const before = after ? Instant.parse(after[0]) : null;
  // One more than the page from each source, so a page that ends where a source does still knows whether more follows.
  const ask = limit + 1;
  const shown = (candidate: InboxKind) => kind === null || kind === candidate;
  const items: InboxHistoryItem[] = [];
  const unavailable = new Set<string>();

  const built = [
    {
      kind: 'approval',
      read: async () => (await decidedApprovals(ctx, { before, limit: ask })).map((view): InboxHistoryItem => ({
        ...BLANK,
        id: `approval:${view.decisionId}`,
        kind: 'approval',
        source: BUILT_SOURCES.approval,
        sourceId: view.decisionId,
        titleKey: view.requestLabelKey,
        party: view.requesterName ? { role: 'requester', name: view.requesterName, ...(view.requesterPersonId ? { personId: view.requesterPersonId } : {}) } : null,
        onBehalfOf: view.onBehalfOf ? view.onBehalfOf.name : null,
        decidedAt: view.decidedAt,
        outcome: view.outcome,
        link: view.link,
      })),
    },
    {
      kind: 'task',
      read: async () => (await completedTasks(ctx, { before, limit: ask })).map((view): InboxHistoryItem => ({
        ...BLANK,
        id: `task:${view.taskId}`,
        kind: 'task',
        source: BUILT_SOURCES.task,
        sourceId: view.taskId,
        title: view.title,
        titleKey: view.titleKey,
        party: view.personName ? { role: 'subject', name: view.personName, ...(view.personId ? { personId: view.personId } : {}) } : null,
        decidedAt: view.completedAt,
        outcome: 'completed',
        link: view.link,
      })),
    },
    {
      kind: 'acceptance',
      read: async () => (await myAcceptances(ctx, {})).accepted.flatMap((view): InboxHistoryItem[] => {
        const acceptedAt = view.acceptance?.acceptedAt ?? view.closedAt;
        if (!acceptedAt || (before !== null && acceptedAt > before)) return [];
        return [{
          ...BLANK,
          id: `acceptance:${view.id}`,
          kind: 'acceptance',
          source: BUILT_SOURCES.acceptance,
          sourceId: view.id,
          title: view.title,
          documentType: view.type || null,
          decidedAt: acceptedAt,
          outcome: 'accepted',
          link: ACCEPTANCES_PAGE,
        }];
      }),
    },
  ] as const;
  for (const source of built) {
    if (!shown(source.kind) || !mayRead(ctx, source.kind)) continue;
    const read = await readSource(ctx, BUILT_SOURCES[source.kind], source.read);
    if (read.ok) items.push(...read.value);
    else unavailable.add(BUILT_SOURCES[source.kind]);
  }
  for (const source of registeredSources()) {
    const history = source.history;
    if (!history || !shown(source.kind) || !mayRead(ctx, source)) continue;
    const read = await readSource(ctx, source.key, async () => (await history(ctx, { before, limit: ask })).map(item => fromSourceHistory(source, item)));
    if (read.ok) items.push(...read.value);
    else unavailable.add(source.key);
  }

  const page = historyPageOf(items, { after, limit });
  return { items: page.items, next: page.next, unavailable: [...unavailable] };
});

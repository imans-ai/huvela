/**
 * The Inbox's composables. Exported by the module's client entry (`./index.ts`).
 */
import { type MaybeRefOrGetter, ref, toValue } from 'vue';
import { useI18n } from '#imports';
import { type HuvelaCommand, type HuvelaQuery, useHuvelaCommand, useHuvelaQuery } from '../screens';
import type { InboxHistoryPage, InboxItem, InboxKind, InboxPage } from './forms';
import { inboxRenderers } from './renderers';
import type { BulkResult } from './split';

const BASE = '/api/huvela/ui/inbox';

export const INBOX_PAGE_SIZE = 25;

/** The split view reads this many items at once, the most the route gives. */
export const INBOX_SPLIT_SIZE = 100;

/**
 * One page of what waits for the viewer, optionally of one kind. `after` is the `next` of the page
 * before (`undefined` for the first); the query reads again when either changes.
 */
export function useInbox(kind: MaybeRefOrGetter<InboxKind | null>, after: MaybeRefOrGetter<string | undefined>, limit: number = INBOX_PAGE_SIZE): HuvelaQuery<InboxPage> {
  return useHuvelaQuery<InboxPage>(BASE, {
    query: () => ({ kind: toValue(kind) ?? undefined, after: toValue(after), limit }),
    isEmpty: page => page.counts.total === 0 && page.unavailable.length === 0,
  });
}

/** One page of what the viewer already acted on, newest first, optionally of one kind. */
export function useInboxHistory(kind: MaybeRefOrGetter<InboxKind | null>, after: MaybeRefOrGetter<string | undefined>, limit: number = INBOX_PAGE_SIZE): HuvelaQuery<InboxHistoryPage> {
  return useHuvelaQuery<InboxHistoryPage>(`${BASE}/history`, {
    query: () => ({ kind: toValue(kind) ?? undefined, after: toValue(after), limit }),
    isEmpty: page => page.items.length === 0 && page.unavailable.length === 0,
  });
}

/** Says the viewer saw one of their Inbox Acknowledgements (its Inbox `id`); it leaves their Inbox. */
export function useMarkSeen(): HuvelaCommand<{ id: string }, { id: string }> {
  return useHuvelaCommand<{ id: string }, { id: string }>('POST', `${BASE}/seen`);
}

export interface InboxApprover {
  /** Whether a run is in progress. */
  readonly pending: boolean;
  /**
   * Approves each item with no input, one after the other, each through its owner's decision route
   * with the version it was shown with (the renderer's `approval`): every decision is validated and
   * audited as a single one is. An item that cannot be approved without input is refused with a reason.
   */
  approve(items: readonly InboxItem[]): Promise<BulkResult[]>;
}

/** Approval with no input, for the bulk bar and the phone's one tap. */
export function useInboxApprover(): InboxApprover {
  const { t } = useI18n();
  const path = ref('');
  const command = useHuvelaCommand<Readonly<Record<string, unknown>>, unknown>('POST', path);
  const running = ref(false);
  return {
    get pending() {
      return running.value;
    },
    async approve(items) {
      running.value = true;
      const results: BulkResult[] = [];
      try {
        for (const item of items) {
          const approval = inboxRenderers.approvalOf(item);
          if (!approval) {
            results.push({ id: item.id, ok: false, reason: t('huvela.inbox.bulk.needs_input') });
            continue;
          }
          path.value = approval.path;
          const done = await command.run(approval.input, approval.expectedVersion === undefined ? {} : { expectedVersion: approval.expectedVersion });
          results.push(done === undefined ? { id: item.id, ok: false, reason: command.message ?? t('huvela.inbox.bulk.refused') } : { id: item.id, ok: true });
        }
      }
      finally {
        running.value = false;
      }
      return results;
    },
  };
}

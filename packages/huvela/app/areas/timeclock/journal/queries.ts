/**
 * The journal group's composables: the punch page's read, the punch itself and older receipts.
 * Exported by the area's client entry; the components of this folder import them from here.
 */
import { type MaybeRefOrGetter, ref, toValue } from 'vue';
import { type HuvelaCommand, type HuvelaQuery, type Failure, describeFailure, useHuvelaCommand, useHuvelaQuery, useScreensFetch } from '../../../kernel/screens';
import type { MyTimeView, PunchInput, PunchResult, ReceiptView, ReceiptsPage } from './types';

const BASE = '/api/huvela/ui/timeclock/me';

/** The punch page: server clock, my relationships, today's marks and the last 48 hours of receipts. */
export function useMyTime(relationshipId: MaybeRefOrGetter<string | undefined>): HuvelaQuery<MyTimeView> {
  return useHuvelaQuery<MyTimeView>(`${BASE}/time`, {
    query: () => {
      const id = toValue(relationshipId);
      return id ? { relationshipId: id } : {};
    },
  });
}

/** The punch command. Send the tap's key both as the body's key and as `Idempotency-Key`. */
export function usePunch(): HuvelaCommand<PunchInput, PunchResult> {
  return useHuvelaCommand<PunchInput, PunchResult>('POST', `${BASE}/punches`);
}

/** My receipts, newest first, loaded a page at a time. */
export function useMyReceipts(relationshipId: MaybeRefOrGetter<string | undefined>) {
  const fetcher = useScreensFetch();
  const items = ref<ReceiptView[]>([]);
  const nextBefore = ref<string | null>(null);
  const pending = ref(false);
  const failure = ref<Failure | null>(null);
  const done = ref(false);

  async function load(reset = false): Promise<void> {
    if (pending.value) return;
    pending.value = true;
    failure.value = null;
    try {
      const id = toValue(relationshipId);
      const before = reset ? undefined : nextBefore.value ?? undefined;
      const page = await fetcher(`${BASE}/receipts`, { query: { relationshipId: id, before, limit: 50 } }) as ReceiptsPage;
      items.value = reset ? [...page.items] : [...items.value, ...page.items];
      nextBefore.value = page.nextBefore;
      done.value = page.nextBefore === null;
    }
    catch (error) {
      failure.value = describeFailure(error);
    }
    finally {
      pending.value = false;
    }
  }

  return { items, nextBefore, pending, failure, done, load };
}

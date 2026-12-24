/**
 * `useInboxSelection(list)`: the state of the Inbox page that lives in the URL and in the list, so
 * the page holds no rules of its own.
 *
 * - `tab`, `kind` and `item` are `?tab=`, `?kind=` and `?item=<kind>:<id>`: a copied URL reopens the
 *   same tab, filter and item. Changing one replaces the history entry and keeps the others.
 * - `cursor` is the keyboard's place in the list (`j`, `k`), apart from the opened item until
 *   `Enter` opens it; `move`, `open` and `advance` (to the next item once the current one is done)
 *   follow the order of `list`, the items as the page shows them.
 * - `checked` is the bulk selection, with the reason each item the last run refused stays selected
 *   for (`refusals`); items that left the list leave the selection.
 */
import { type MaybeRefOrGetter, computed, ref, toValue, watch } from 'vue';
import { navigateTo, useRoute } from '#imports';
import type { InboxKind } from './forms';
import { type BulkSummary, type InboxTab, type Movement, nextItem, parseItemParam, parseKindParam, parseTabParam } from './split';

export interface InboxSelection {
  readonly tab: InboxTab;
  readonly kind: InboxKind | null;
  /** The opened item's id, from `?item=`. */
  readonly item: string | null;
  /** Where the keyboard is in the list. */
  readonly cursor: string | null;
  readonly checked: readonly string[];
  /** Why each item still selected after a bulk run was refused. */
  readonly refusals: Readonly<Record<string, string>>;
  setTab(tab: InboxTab): void;
  setKind(kind: InboxKind | null): void;
  /** Opens an item (or none) in the pane. */
  open(id: string | null): void;
  /** Moves the cursor (`j`, `k`) and returns where it went; `advance` opens the item after the current one. */
  move(key: Movement): string | null;
  /**
   * Opens what follows `from` (default: the opened item) once it was acted on: call it before the
   * list is read again, while the item is still in it.
   */
  advance(from?: string | null): void;
  isChecked(id: string): boolean;
  toggle(id: string, value?: boolean): void;
  clear(): void;
  /** Keeps the refused items selected, with their reasons, after a bulk run. */
  settle(summary: BulkSummary): void;
}

export function useInboxSelection(list: MaybeRefOrGetter<readonly { readonly id: string }[]>): InboxSelection {
  const route = useRoute();
  const tab = computed(() => parseTabParam(route.query.tab));
  const kind = computed(() => parseKindParam(route.query.kind));
  const item = computed(() => parseItemParam(route.query.item));
  const cursor = ref<string | null>(item.value);
  const checked = ref<string[]>([]);
  const refusals = ref<Record<string, string>>({});

  function patch(values: Record<string, string | null>): void {
    const query: Record<string, string> = {};
    for (const [key, value] of Object.entries({ ...route.query, ...values })) {
      const text = Array.isArray(value) ? value[0] : value;
      if (typeof text === 'string' && text.length > 0) query[key] = text;
    }
    void navigateTo({ query }, { replace: true });
  }

  watch(item, (id) => {
    if (id) cursor.value = id;
  });
  watch(() => toValue(list).map(entry => entry.id), (ids) => {
    const present = new Set(ids);
    checked.value = checked.value.filter(id => present.has(id));
    if (cursor.value !== null && !present.has(cursor.value) && cursor.value !== item.value) cursor.value = null;
  });

  function open(id: string | null): void {
    cursor.value = id;
    patch({ item: id });
  }

  return {
    get tab() {
      return tab.value;
    },
    get kind() {
      return kind.value;
    },
    get item() {
      return item.value;
    },
    get cursor() {
      return cursor.value;
    },
    get checked() {
      return checked.value;
    },
    get refusals() {
      return refusals.value;
    },
    setTab(value) {
      checked.value = [];
      patch({ tab: value === 'pending' ? null : value, item: null });
    },
    setKind(value) {
      patch({ kind: value });
    },
    open,
    move(key) {
      const next = nextItem(toValue(list), cursor.value ?? item.value, key);
      if (key === 'advance') open(next);
      else cursor.value = next;
      return next;
    },
    advance(from) {
      open(nextItem(toValue(list), from ?? item.value, 'advance'));
    },
    isChecked(id) {
      return checked.value.includes(id);
    },
    toggle(id, value) {
      const on = value ?? !checked.value.includes(id);
      checked.value = on ? [...new Set([...checked.value, id])] : checked.value.filter(entry => entry !== id);
      if (!on) refusals.value = Object.fromEntries(Object.entries(refusals.value).filter(([key]) => key !== id));
    },
    clear() {
      checked.value = [];
      refusals.value = {};
    },
    settle(summary) {
      checked.value = summary.refused.map(entry => entry.id);
      refusals.value = Object.fromEntries(summary.refused.map(entry => [entry.id, entry.reason]));
    },
  };
}

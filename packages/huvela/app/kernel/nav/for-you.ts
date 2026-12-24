/**
 * The client half of "For you now": the data the server sends the Home card `nav.for-you-now`, and
 * how an item's words are made.
 */

/** Text for the person: a record's own text, or a key of the owning module's locale file. */
export type NavTextView = string | { readonly key: string; readonly params?: Readonly<Record<string, string | number>> };

export interface ForYouItemView {
  /** The source's key (`inbox.waiting`). */
  readonly source: string;
  readonly title: NavTextView;
  /** A path under `/huvela`. */
  readonly href: string;
  /** A local date, when the item has one. */
  readonly due: string | null;
}

/** What the server sends the card. */
export interface ForYouData {
  readonly items: readonly ForYouItemView[];
  /** A source failed or was too slow, so the list may be missing something. */
  readonly incomplete: boolean;
}

type Translate = (key: string, params?: Record<string, unknown>) => string;

/** The words of an item: its own text, or its key translated with its parameters. */
export function textOf(title: NavTextView, t: Translate): string {
  if (typeof title === 'string') return title;
  return title.params ? t(title.key, { ...title.params }) : t(title.key);
}

/**
 * "For you now": a Home block for someone who opens Huvela twice a month, listing the few things
 * that need the person now. Each module that has such things registers a source; `nav` asks them
 * all at once, merges and cuts the list, and shows it as the Home card `nav.for-you-now`.
 */
import type { PermissionCode } from '@imans/app-kit';
import type { Context } from '../http';
import type { LocalDate } from '../time';
import { checkSourceKey, mergeForYou, problemOfDue, problemOfLink } from './domain/sources';
import { withDeadline } from './fan-out';
import { type HomeCardData, defineHomeCard, registerHomeCard } from './home';

/**
 * Text for the person: a record's own text (a name, a title), or a key of the module's own locale
 * file with its parameters, translated by the client.
 */
export type NavText = string | { readonly key: string; readonly params?: Readonly<Record<string, string | number>> };

/** One thing that needs the person now. */
export interface ForYouItem {
  readonly title: NavText;
  /** A path under `/huvela`: where the person acts on it. */
  readonly href: string;
  /** When it is due, if it has a date. Dated items come first. */
  readonly due?: LocalDate;
}

/** A module's answer to "what needs this person now?". */
export interface ForYouSource {
  /** `<module folder>.<snake_case>`, such as `inbox.waiting`. */
  readonly key: string;
  /** Position among the sources, for items due the same day or undated. */
  readonly order?: number;
  /** The Host Permission the viewer must hold for the source to be asked at all. */
  readonly permission?: PermissionCode;
  /**
   * The viewer's items, most pressing first; only the first three are read. Keep it to a lens
   * read of the viewer's own things. `ctx` is outside any transaction: call the module's own query.
   */
  items(ctx: Context): readonly ForYouItem[] | Promise<readonly ForYouItem[]>;
}

/** One item as the Home card shows it. */
export interface ForYouItemView {
  readonly source: string;
  readonly title: NavText;
  readonly href: string;
  readonly due: LocalDate | null;
}

export interface ForYouView {
  readonly items: readonly ForYouItemView[];
  /** At least one source failed or was too slow, so the list may be incomplete. */
  readonly incomplete: boolean;
}

/** Items read from each source. */
export const PER_SOURCE = 3;
/** Items in the block. */
export const FOR_YOU_CAP = 5;

const sources = new Map<string, ForYouSource>();

/** Types and checks a source. */
export function defineForYouSource(source: ForYouSource): ForYouSource {
  checkSourceKey('For you source', source.key);
  return Object.freeze({ ...source });
}

/**
 * Adds a source to "For you now". Called once from the owning module's composition file.
 * Registering the same source again does nothing; another source with a taken key is refused.
 * Returns the unregistration, for tests.
 */
export function registerForYouSource(source: ForYouSource): () => void {
  const taken = sources.get(source.key);
  if (taken && taken !== source) throw new Error(`For you source ${source.key} is registered twice`);
  sources.set(source.key, source);
  return () => {
    if (sources.get(source.key) === source) sources.delete(source.key);
  };
}

function problemOfText(title: unknown): string | null {
  if (typeof title === 'object' && title !== null) {
    const key = (title as { key?: unknown }).key;
    return typeof key === 'string' && key !== '' ? null : 'a title key is a non-empty string';
  }
  return problemOfLink({ title, href: '/huvela' });
}

function problemOfItems(items: readonly ForYouItem[]): string | null {
  if (!Array.isArray(items)) return 'the answer is not a list';
  for (const item of items) {
    const problem = problemOfText(item.title) ?? problemOfLink({ title: 'link', href: item.href }) ?? problemOfDue(item.due);
    if (problem) return problem;
  }
  return null;
}

/**
 * The viewer's "For you now" list, or `null` when no source has anything to say (nothing
 * registered for this viewer, nothing waiting and nothing failed): then Home shows no block.
 * Opens no transaction of its own; each source opens its own read.
 */
export async function forYouNow(ctx: Context): Promise<ForYouView | null> {
  const asked = [...sources.values()]
    .map((source, position) => ({ source, position }))
    .sort((a, b) => (a.source.order ?? Number.POSITIVE_INFINITY) - (b.source.order ?? Number.POSITIVE_INFINITY) || a.position - b.position)
    .map(({ source }) => source)
    .filter(source => !source.permission || ctx.can(source.permission));
  const outcomes = await Promise.all(asked.map(source => withDeadline(
    `For you source ${source.key}`,
    () => source.items(ctx),
    problemOfItems,
  )));
  const incomplete = outcomes.some(outcome => outcome.state === 'unavailable');
  const answered = asked.flatMap((source, position) => {
    const outcome = outcomes[position];
    if (!outcome || outcome.state === 'unavailable') return [];
    const items = outcome.value.map((item) => {
      const view: ForYouItemView = { source: source.key, title: item.title, href: item.href, due: item.due ?? null };
      return item.due === undefined ? { view } : { view, due: item.due };
    });
    return [{ position, items }];
  });
  const items = mergeForYou(answered, PER_SOURCE, FOR_YOU_CAP).map(({ view }) => view);
  if (items.length === 0 && !incomplete) return null;
  return { items, incomplete };
}

/**
 * What the card sends. The list is asked once per request: the card's rule and its data share the
 * answer, keyed by the request's context.
 */
const asked = new WeakMap<Context, Promise<ForYouView | null>>();

function askedOnce(ctx: Context): Promise<ForYouView | null> {
  let answer = asked.get(ctx);
  if (!answer) {
    answer = forYouNow(ctx);
    asked.set(ctx, answer);
  }
  return answer;
}

function titleData(title: NavText): HomeCardData {
  if (typeof title === 'string') return title;
  return title.params ? { key: title.key, params: { ...title.params } } : { key: title.key };
}

/** Home's "For you now" block: shown only when a source has something to say (or failed). */
registerHomeCard(defineHomeCard({
  id: 'nav.for-you-now',
  order: 10,
  visible: async ctx => (await askedOnce(ctx)) !== null,
  data: async (ctx): Promise<HomeCardData> => {
    const view = await askedOnce(ctx);
    return {
      incomplete: view?.incomplete ?? false,
      items: (view?.items ?? []).map(item => ({
        source: item.source,
        title: titleData(item.title),
        href: item.href,
        due: item.due,
      })),
    };
  },
}));

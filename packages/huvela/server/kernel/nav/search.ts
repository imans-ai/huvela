/**
 * Search across Huvela: one box, every registered source asked at once, each under its own
 * visibility. There is no shared index and no `search` kernel: a source is a module's own query
 * over its own records, and `nav` only fans out, caps and groups.
 */
import type { PermissionCode } from '@imans/app-kit';
import type { Context, Query } from '../http';
import { foldSearchText } from './domain/fold';
import { capped, checkSourceKey, problemOfKind, problemOfLink } from './domain/sources';
import { withDeadline } from './fan-out';
import { defineHomeCard, registerHomeCard } from './home';

/** One result: what the person reads and where it leads. */
export interface SearchHit {
  /** The record's own text (a name, a title), already in the reader's language. */
  readonly title: string;
  /** A path under `/huvela`. */
  readonly href: string;
  /** What kind of record, in the source's snake_case (`article`, `person`). */
  readonly kind: string;
}

/** What a source is asked. */
export interface SearchRequest {
  /** The text as the person typed it, trimmed. */
  readonly text: string;
  /** The same text folded by `foldSearchText`, to match a column folded the same way. */
  readonly folded: string;
  /** The most hits `nav` will read; returning more is harmless, they are cut. */
  readonly limit: number;
}

/** A module's search over its own records. */
export interface SearchSource {
  /** `<module folder>.<snake_case>`, such as `services.articles`. */
  readonly key: string;
  /** The group's heading, an i18n key of the module's own locale file. */
  readonly labelKey: string;
  /** Position among the groups; sources without one follow, in registration order. */
  readonly order?: number;
  /** The Host Permission the viewer must hold for the source to be asked at all. */
  readonly permission?: PermissionCode;
  /**
   * The viewer's hits, best first, title and keyword matches before body matches. The source
   * applies its own visibility before ranking, counting or cutting: a record the viewer may not see
   * is absent, never a locked row. `ctx` is outside any transaction: call the module's own query,
   * which opens its read.
   */
  search(ctx: Context, request: SearchRequest): readonly SearchHit[] | Promise<readonly SearchHit[]>;
}

/** One source's group of results. */
export type SearchGroupView
  = | { readonly key: string; readonly labelKey: string; readonly state: 'found'; readonly hits: readonly SearchHit[]; readonly more: boolean }
    | { readonly key: string; readonly labelKey: string; readonly state: 'unavailable' };

export interface SearchView {
  /** The text searched, trimmed. */
  readonly text: string;
  /**
   * The groups in source order: a source that found something, or one that could not answer
   * (failed or too slow), which is not the same as finding nothing. A source that found nothing
   * has no group.
   */
  readonly groups: readonly SearchGroupView[];
}

export interface SearchInput {
  readonly text: string;
  /** Only these sources (their keys); unknown keys are ignored. */
  readonly groups?: readonly string[];
}

/** Hits shown per group. */
export const GROUP_CAP = 5;
/** Hits shown when the search is narrowed to one group (the search page's "more of this"). */
export const FOCUSED_CAP = 20;
/** Shorter text searches nothing. */
export const MIN_TEXT = 2;
/** Longer text is cut. */
export const MAX_TEXT = 100;

const sources = new Map<string, SearchSource>();

/** Types and checks a source. */
export function defineSearchSource(source: SearchSource): SearchSource {
  checkSourceKey('Search source', source.key);
  return Object.freeze({ ...source });
}

/**
 * Adds a source to the search. Called once from the owning module's composition file.
 * Registering the same source again does nothing; another source with a taken key is refused.
 * Returns the unregistration, for tests.
 */
export function registerSearchSource(source: SearchSource): () => void {
  const taken = sources.get(source.key);
  if (taken && taken !== source) throw new Error(`Search source ${source.key} is registered twice`);
  sources.set(source.key, source);
  return () => {
    if (sources.get(source.key) === source) sources.delete(source.key);
  };
}

function inOrder(viewer: Context, only: readonly string[] | undefined): SearchSource[] {
  return [...sources.values()]
    .map((source, position) => ({ source, position }))
    .sort((a, b) => (a.source.order ?? Number.POSITIVE_INFINITY) - (b.source.order ?? Number.POSITIVE_INFINITY) || a.position - b.position)
    .map(({ source }) => source)
    .filter(source => (only === undefined || only.includes(source.key)) && (!source.permission || viewer.can(source.permission)));
}

function problemOfHits(hits: readonly SearchHit[]): string | null {
  if (!Array.isArray(hits)) return 'the answer is not a list';
  for (const hit of hits) {
    const problem = problemOfLink(hit) ?? problemOfKind(hit.kind);
    if (problem) return problem;
  }
  return null;
}

async function run(ctx: Context, input: SearchInput): Promise<SearchView> {
  const text = input.text.trim().slice(0, MAX_TEXT).trim();
  if ([...text].length < MIN_TEXT) return { text, groups: [] };
  const asked = inOrder(ctx, input.groups);
  const cap = input.groups !== undefined && asked.length === 1 ? FOCUSED_CAP : GROUP_CAP;
  const request: SearchRequest = Object.freeze({ text, folded: foldSearchText(text), limit: cap + 1 });
  const outcomes = await Promise.all(asked.map(source => withDeadline(
    `search source ${source.key}`,
    () => source.search(ctx, request),
    problemOfHits,
  )));
  const groups = asked.flatMap((source, index): SearchGroupView[] => {
    const outcome = outcomes[index];
    if (!outcome || outcome.state === 'unavailable') return [{ key: source.key, labelKey: source.labelKey, state: 'unavailable' }];
    if (outcome.value.length === 0) return [];
    const { shown, more } = capped(outcome.value, cap);
    return [{
      key: source.key,
      labelKey: source.labelKey,
      state: 'found',
      hits: shown.map(hit => ({ title: hit.title, href: hit.href, kind: hit.kind })),
      more,
    }];
  });
  return { text, groups };
}

/**
 * Searches every source the viewer may use, in parallel, and groups the results by source in
 * source order, five per group (twenty when `groups` names one source). A source that fails, is
 * slow or answers something malformed is reported `unavailable`; the search itself never fails
 * because of one. Search text is not logged.
 *
 * Unlike other queries it opens no transaction of its own: each source opens its own read. Called
 * from inside another operation, the sources join that operation's transaction instead.
 */
export const search: Query<SearchInput, SearchView> = Object.freeze(Object.assign(
  (ctx: Context, input: SearchInput) => run(ctx, input),
  { operation: 'nav.search', kind: 'query' as const },
));

/** Home's search box: shown when at least one source is open to the viewer. */
registerHomeCard(defineHomeCard({
  id: 'nav.search',
  order: 5,
  visible: ctx => inOrder(ctx, undefined).length > 0,
}));

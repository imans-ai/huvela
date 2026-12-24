/**
 * My requests: every request the person made, from every registered request source, in one list,
 * newest first, with the same four states for all.
 *
 * `myRequests(ctx, { scope?, cursor? })`: `open` (waiting for the person or in progress, the
 * default) or `closed` (done or cancelled), twenty rows a page, `next` the cursor of the next page.
 * Each source is asked at once, outside any transaction (each opens its own read, as `nav`'s
 * sources do), with a deadline: a source that throws, is silent for two seconds or answers a
 * malformed row (one that does not say whether it is restricted, above all) is listed in
 * `unavailable`, and the rest are shown. A restricted row is neutralised here, in one place: its
 * title becomes "Confidential request · <reference>" and its kind is dropped. Rows of the wrong
 * scope are left out.
 */
import { linkedPersonOf } from '../../../kernel/access';
import { loggable } from '../../../kernel/errors';
import { type Context, type Query, defineQuery } from '../../../kernel/http';
import type { NavText } from '../../../kernel/nav';
import { Instant } from '../../../kernel/time';
import {
  REQUESTS_PAGE, REQUEST_SCOPES, type RequestScope, type RequestState, decodeCursor, encodeCursor, inScope, mergePage, problemOfRow,
} from './domain/catalog';
import { refuse } from './errors';
import { OFFER_KEY } from './kinds';
import { type RequestSourceDefinition, type RequestSourceRow, requestSources } from './registry';

/** How long a source may take before it is reported unavailable. */
export const REQUEST_SOURCE_DEADLINE_MS = 2000;

export interface MyRequestsInput {
  readonly scope?: RequestScope;
  readonly cursor?: string | null;
}

/** One row of My requests. */
export interface MyRequestView {
  /** `<source id>:<row id>`, unique in the list. */
  readonly key: string;
  readonly sourceId: string;
  /** The source's name, a key of its locale file. */
  readonly sourceLabelKey: string;
  readonly id: string;
  readonly reference: string | null;
  /** The source's kind; `null` on a restricted row. */
  readonly kind: string | null;
  readonly title: NavText;
  readonly state: RequestState;
  readonly waitingForYou: boolean;
  readonly restricted: boolean;
  readonly to: string;
  readonly updatedAt: Instant;
}

export interface MyRequestsView {
  /** The viewer is linked to a Person; without one there is nothing to list. */
  readonly linked: boolean;
  readonly scope: RequestScope;
  readonly items: readonly MyRequestView[];
  /** The cursor of the next page, or `null` on the last. */
  readonly next: string | null;
  /** Sources that could not answer: the list may be missing their rows. */
  readonly unavailable: readonly { readonly sourceId: string; readonly labelKey: string }[];
}

type Outcome
  = | { readonly state: 'answered'; readonly rows: readonly RequestSourceRow[] }
    | { readonly state: 'unavailable' };

/** Asks one source with a deadline; never throws. */
async function ask(source: RequestSourceDefinition, work: () => readonly RequestSourceRow[] | Promise<readonly RequestSourceRow[]>): Promise<Outcome> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<'late'>((resolve) => {
    timer = setTimeout(() => resolve('late'), REQUEST_SOURCE_DEADLINE_MS);
  });
  const answer = Promise.resolve().then(work);
  try {
    const first = await Promise.race([answer.then(rows => ({ rows })), late]);
    if (first === 'late') {
      answer.catch((error: unknown) => console.error(`[huvela] request source ${source.id} failed after its deadline`, loggable(error)));
      console.warn(`[huvela] request source ${source.id} did not answer within ${REQUEST_SOURCE_DEADLINE_MS} ms`);
      return { state: 'unavailable' };
    }
    if (!Array.isArray(first.rows)) {
      console.error(`[huvela] request source ${source.id} answered something that is not a list`);
      return { state: 'unavailable' };
    }
    for (const row of first.rows as readonly unknown[]) {
      const problem = typeof row === 'object' && row !== null ? problemOfRow(row as Record<string, unknown>) : 'a row is not an object';
      if (problem) {
        console.error(`[huvela] request source ${source.id} answered a malformed row: ${problem}`);
        return { state: 'unavailable' };
      }
    }
    return { state: 'answered', rows: first.rows };
  }
  catch (error) {
    console.error(`[huvela] request source ${source.id} failed`, loggable(error));
    return { state: 'unavailable' };
  }
  finally {
    clearTimeout(timer);
  }
}

function rowView(source: RequestSourceDefinition, row: RequestSourceRow): MyRequestView {
  const reference = row.reference ?? null;
  return {
    key: `${source.id}:${row.id}`,
    sourceId: source.id,
    sourceLabelKey: source.labelKey,
    id: row.id,
    reference,
    kind: row.restricted ? null : row.kind,
    title: row.restricted
      ? (reference === null ? { key: `${OFFER_KEY}.my_requests.confidential` } : { key: `${OFFER_KEY}.my_requests.confidential_reference`, params: { reference } })
      : row.title,
    state: row.state,
    waitingForYou: row.waitingForYou,
    restricted: row.restricted,
    to: row.to,
    updatedAt: row.updatedAt,
  };
}

/** Whether the actor is linked to a Person, read in its own short transaction. */
const linkedViewer = defineQuery('services.myRequestsViewer', async (ctx, _input: Record<string, never>): Promise<boolean> => (await linkedPersonOf(ctx)) !== null);

async function run(ctx: Context, input: MyRequestsInput): Promise<MyRequestsView> {
  const scope = input.scope ?? 'open';
  if (!(REQUEST_SCOPES as readonly string[]).includes(scope)) throw refuse('invalid_input', 'unknown_scope', ['scope']);
  const cursor = input.cursor ? decodeCursor(input.cursor) : null;
  if (input.cursor && cursor === null) throw refuse('invalid_input', 'bad_cursor', ['cursor']);
  if (!await linkedViewer(ctx, {})) return { linked: false, scope, items: [], next: null, unavailable: [] };

  const asked = requestSources().filter(source => !source.permission || ctx.can(source.permission));
  const request = Object.freeze({ scope, until: cursor ? Instant.parse(cursor.at) : null, limit: REQUESTS_PAGE * 2 });
  const outcomes = await Promise.all(asked.map(source => ask(source, () => source.listMine(ctx, request))));
  const rows: MyRequestView[] = [];
  const unavailable: { sourceId: string; labelKey: string }[] = [];
  asked.forEach((source, index) => {
    const outcome = outcomes[index];
    if (!outcome || outcome.state === 'unavailable') {
      unavailable.push({ sourceId: source.id, labelKey: source.labelKey });
      return;
    }
    for (const row of outcome.rows) {
      if (inScope(row.state, scope)) rows.push(rowView(source, row));
    }
  });
  const page = mergePage(rows, cursor, REQUESTS_PAGE);
  return { linked: true, scope, items: page.items, next: page.next ? encodeCursor(page.next) : null, unavailable };
}

/**
 * The viewer's requests from every source, merged. Like `nav.search`, it opens no transaction of
 * its own: each source opens its own read.
 */
export const myRequests: Query<MyRequestsInput, MyRequestsView> = Object.freeze(Object.assign(
  (ctx: Context, input: MyRequestsInput) => run(ctx, input),
  { operation: 'services.myRequests', kind: 'query' as const },
));

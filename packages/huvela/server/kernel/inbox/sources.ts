/**
 * The Inbox's source registry: an area adds what waits for a person in its own
 * domain (review work, a Read Confirmation Request, a Service Request waiting for its requester, a
 * due Formality) by registering a source from its composition file.
 *
 * A source answers two questions about the current viewer, in their session: what waits for them
 * (`pending`) and how many (`count`). It gives one kind of item: `work` (acted on where the item
 * links) or `acknowledgement` (an Inbox Acknowledgement: it asks only to be seen, and the source
 * records the "seen" in `acknowledge`). The Inbox decides nothing else about an item: it merges,
 * orders and pages the items with the built ones, re-checks the source's Permission on every read,
 * and leaves out (and reports) a source that fails.
 *
 * The client shows a registered source's items with the renderer registered for its key, else with
 * the default row (`app/kernel/inbox`).
 */
import type { PermissionCode } from '@imans/app-kit';
import { sql } from 'drizzle-orm';
import { loggable } from '../errors';
import type { CommandContext, OperationContext } from '../http';
import type { Id } from '../ids';
import type { LocalDate } from '../time';
import { type Position, SOURCE_KINDS, type SourceKind } from './domain/order';

/** Who an item is about or comes from, as its owner names them. */
export interface InboxParty {
  readonly personId?: Id;
  /** `requester`: who asked; `subject`: the person the work is about. */
  readonly role: 'requester' | 'subject';
  readonly name: string;
}

/** Values a copy key is filled with. */
export type InboxParams = Readonly<Record<string, string | number>>;

/** One item a registered source gives. */
export interface InboxSourceItem {
  /** The owner's id of the item, stable while it waits (`[\w.:-]`, at most 200). */
  readonly id: string;
  /** The text to show when the owner's user wrote one. */
  readonly title?: string | null;
  /** The copy key to show instead, in the owner's own locale file, filled with `params`. */
  readonly titleKey?: string | null;
  readonly params?: InboxParams;
  readonly party?: InboxParty | null;
  /** When the item started waiting, as an ISO instant. */
  readonly since?: string | null;
  readonly dueOn?: LocalDate | null;
  /** Whether the due day has passed, as the owner reads it in its own zone. */
  readonly overdue?: boolean;
  /** Where it is acted on (a `work` item must have one) or, for an acknowledgement, what it is about. */
  readonly link?: string | null;
  /** The owner's version, sent back when acting. */
  readonly version?: number;
  /** What the source's client renderer needs besides the rest, as plain JSON. */
  readonly detail?: Readonly<Record<string, unknown>> | null;
}

/** The page a source is asked for. */
export interface InboxSourcePage {
  /**
   * Where the page starts, or `null` for the first: a source may leave out items that sort strictly
   * before it (Inbox order: overdue, then dated by due day, then undated; then by `since`).
   */
  readonly after: Position | null;
  /** A source may stop after this many items in Inbox order from `after`; returning all is always right. */
  readonly limit: number;
}

/** What became of an item the viewer acted on, in the Inbox's history. */
export const HISTORY_OUTCOMES = ['approved', 'returned', 'rejected', 'completed', 'accepted', 'seen', 'done'] as const;
export type HistoryOutcome = (typeof HISTORY_OUTCOMES)[number];

/** One item a registered source says the viewer already acted on. */
export interface InboxSourceHistoryItem {
  /** The owner's id of what was decided (`[\w.:-]`, at most 200), unique within the source. */
  readonly id: string;
  readonly title?: string | null;
  readonly titleKey?: string | null;
  readonly params?: InboxParams;
  readonly party?: InboxParty | null;
  /** When the viewer acted, as an ISO instant. */
  readonly decidedAt: string;
  readonly outcome: HistoryOutcome;
  /** Where the record is shown, if anywhere. */
  readonly link?: string | null;
}

/** The page of history a source is asked for. */
export interface InboxSourceHistoryPage {
  /** Leave out what was decided after this instant (inclusive), or `null` for the newest. */
  readonly before: string | null;
  /**
   * A source may stop after this many items, newest first, as long as it returns every item at the
   * last instant it returns; returning all is always right.
   */
  readonly limit: number;
}

export interface InboxSource {
  /** `<module folder>.<snake_case>` (`performance.review_work`), unique. */
  readonly key: string;
  readonly kind: SourceKind;
  /**
   * The Host Permission the owner's acting route asks; the Inbox reads the source only for a viewer
   * who holds it. Without one, everyone with the Inbox (`huvela.self.use`) is asked.
   */
  readonly permission?: PermissionCode;
  /** What waits for the current viewer, in any order. */
  pending(ctx: OperationContext, page: InboxSourcePage): Promise<readonly InboxSourceItem[]>;
  /** How many items wait for the current viewer, and how many of them are overdue. */
  count(ctx: OperationContext): Promise<{ readonly total: number; readonly overdue: number }>;
  /**
   * An acknowledgement source records that the current viewer saw one of their items, with its audit
   * event, inside the Inbox's `markSeen` command. It answers `false`, recording nothing, when the id
   * is not one of the viewer's own items still waiting.
   */
  acknowledge?(ctx: CommandContext, item: { readonly id: string }): Promise<boolean>;
  /** What the current viewer already acted on, newest first, for the Inbox's History tab. */
  history?(ctx: OperationContext, page: InboxSourceHistoryPage): Promise<readonly InboxSourceHistoryItem[]>;
}

const SOURCE_KEY = /^[a-z][a-z0-9-]*\.[a-z][a-z0-9_]*$/;

/** The keys of the three built owners, which are not registered. */
export const BUILT_SOURCES = {
  approval: 'approvals.pending_steps',
  task: 'tasks.pending_tasks',
  acceptance: 'documents.pending_acceptances',
} as const;

const registered = new Map<string, InboxSource>();

/**
 * Registers an Inbox source, from the owner's composition file. Registering the same source again
 * is harmless; another source under a key already taken is refused. Returns the unregistration, for
 * tests.
 */
export function registerInboxSource(source: InboxSource): () => void {
  if (!SOURCE_KEY.test(source.key)) throw new TypeError(`An Inbox source key is <module>.<snake_case>, not "${source.key}"`);
  if (Object.values(BUILT_SOURCES).includes(source.key as never)) throw new TypeError(`The Inbox source ${source.key} is built in`);
  if (!SOURCE_KINDS.includes(source.kind)) throw new TypeError(`An Inbox source gives work or acknowledgement items, not "${String(source.kind)}"`);
  if (source.kind === 'acknowledgement' && !source.acknowledge) throw new TypeError(`The acknowledgement source ${source.key} records what was seen: give it acknowledge()`);
  const taken = registered.get(source.key);
  if (taken && taken !== source) throw new TypeError(`The Inbox source ${source.key} is registered twice`);
  registered.set(source.key, source);
  return () => {
    if (registered.get(source.key) === source) registered.delete(source.key);
  };
}

/** The registered sources, in registration order (the composition root's boot order). */
export function registeredSources(): readonly InboxSource[] {
  return [...registered.values()];
}

/** The registered source under a key, if any. */
export function sourceOf(key: string): InboxSource | null {
  return registered.get(key) ?? null;
}

/** What reading one source gave: its value, or that it failed. */
export type SourceRead<T> = { readonly ok: true; readonly value: T } | { readonly ok: false };

let savepoints = 0;

/**
 * Reads one source so that its failure cannot break the Inbox: inside a savepoint of the read's
 * transaction (a failed statement would otherwise abort the reads after it), logging the failure.
 */
export async function readSource<T>(ctx: OperationContext, key: string, read: () => Promise<T>): Promise<SourceRead<T>> {
  savepoints += 1;
  const name = sql.raw(`inbox_source_${savepoints}`);
  await ctx.tx.execute(sql`SAVEPOINT ${name}`);
  try {
    const value = await read();
    await ctx.tx.execute(sql`RELEASE SAVEPOINT ${name}`);
    return { ok: true, value };
  }
  catch (error) {
    await ctx.tx.execute(sql`ROLLBACK TO SAVEPOINT ${name}`);
    console.warn(`[huvela] the Inbox source ${key} failed; the Inbox is shown without it`, loggable(error));
    return { ok: false };
  }
}

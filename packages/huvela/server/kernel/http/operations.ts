/**
 * The command and query runners (ADR 0010): the only way an operation gets a transaction.
 *
 * - A command runs in exactly one transaction. Called from inside another operation's
 *   transaction (an area calling another area's entry point), it joins that transaction.
 * - A command may be told the version the caller expects (`ctx.expectVersion` compares it) and an
 *   idempotency key (a repeated key returns the first result without running again).
 * - Before the outermost command commits, the commit checks other kernel modules registered run
 *   on its context (the audit module checks that an audit event was written).
 * - After the outermost command commits, the work other modules queued with `afterCommit` runs.
 * - A query runs in a transaction too, for a consistent read, with no checks.
 */
import { createHash } from 'node:crypto';
import { and, eq } from 'drizzle-orm';
import { HuvelaError, loggable } from '../errors';
import {
  type CommandContext, type Context, type OperationContext, type TransactionScope, bindContext, contextInternals,
} from './context';
import { idempotencyKey as idempotencyKeyTable } from './schema';

export interface CommandOptions {
  /** The aggregate version the caller last read; a different current version is a `version_conflict`. */
  readonly expectedVersion?: number;
  /** A key the caller chose for this attempt; the same key again returns the first result. */
  readonly idempotencyKey?: string;
}

/** An entry point that changes state: `command(ctx, input, options?)`. */
export interface Command<I, O> {
  (ctx: Context, input: I, options?: CommandOptions): Promise<O>;
  readonly operation: string;
  readonly kind: 'command';
}

/** An entry point that reads: `query(ctx, input)`. */
export interface Query<I, O> {
  (ctx: Context, input: I): Promise<O>;
  readonly operation: string;
  readonly kind: 'query';
}

export type CommitCheck = (ctx: CommandContext) => void | Promise<void>;

const OPERATION_NAME = /^[a-z][a-z0-9-]*\.[a-z][a-zA-Z0-9]*$/;
const IDEMPOTENCY_KEY = /^[\w.:-]{1,200}$/;

const commitChecks = new Map<string, CommitCheck>();

/**
 * Registers a check that runs inside every outermost command's transaction, after the command
 * and before the commit; a check that throws rolls the command back. Called from a module's
 * composition file. Registering a name again replaces it. Returns the unregistration, for tests.
 */
export function registerCommitCheck(name: string, check: CommitCheck): () => void {
  commitChecks.set(name, check);
  return () => {
    if (commitChecks.get(name) === check) commitChecks.delete(name);
  };
}

function assertOperationName(name: string): void {
  if (!OPERATION_NAME.test(name)) throw new TypeError(`An operation is named <module>.<operation>, not "${name}"`);
}

function jsonForm(value: unknown): unknown {
  return value === undefined ? undefined : JSON.parse(JSON.stringify(value));
}

/** JSON with sorted keys, so the same input always hashes the same. */
function canonicalJson(value: unknown): string {
  return JSON.stringify(value, (_key, item: unknown) => (
    item && typeof item === 'object' && !Array.isArray(item)
      ? Object.fromEntries(Object.entries(item as Record<string, unknown>).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)))
      : item
  )) ?? 'undefined';
}

function checkOptions(options: CommandOptions): void {
  const { expectedVersion, idempotencyKey } = options;
  if (expectedVersion !== undefined && !(Number.isSafeInteger(expectedVersion) && expectedVersion >= 0)) {
    throw new HuvelaError('invalid_input', { message: 'The expected version is a whole number', details: { expectedVersion } });
  }
  if (idempotencyKey !== undefined && !IDEMPOTENCY_KEY.test(idempotencyKey)) {
    throw new HuvelaError('invalid_input', { message: 'An idempotency key has 1 to 200 letters, digits, ".", ":", "-" or "_"' });
  }
}

/**
 * Runs `body` with the idempotency key of `options`, if any: the first call records its result in
 * the same transaction; a later call with the same key and input returns that result (in its JSON
 * form, which is what the first call returned too) without running `body`, and says it replayed.
 */
async function withIdempotency<O>(ctx: CommandContext, operation: string, input: unknown, key: string | undefined, body: () => Promise<O>): Promise<{ result: O; replayed: boolean }> {
  if (key === undefined) return { result: await body(), replayed: false };
  const requestHash = createHash('sha256').update(canonicalJson(input)).digest('hex');
  const where = and(
    eq(idempotencyKeyTable.organizationId, ctx.organization.id),
    eq(idempotencyKeyTable.operation, operation),
    eq(idempotencyKeyTable.key, key),
  );
  // Inserting first holds the key: a concurrent attempt with the same key waits here until this
  // transaction ends, then finds the committed row (or, after a rollback, inserts its own).
  const claimed = await ctx.tx.insert(idempotencyKeyTable)
    .values({ organizationId: ctx.organization.id, operation, key, requestHash, result: {} })
    .onConflictDoNothing()
    .returning({ id: idempotencyKeyTable.id });
  if (claimed.length === 0) {
    const [first] = await ctx.tx.select().from(idempotencyKeyTable).where(where);
    if (!first || first.requestHash !== requestHash) {
      throw new HuvelaError('idempotency_replay', { message: `Idempotency key reused with different input for ${operation}` });
    }
    return { result: first.result.value as O, replayed: true };
  }
  const result = jsonForm(await body()) as O;
  await ctx.tx.update(idempotencyKeyTable).set({ result: result === undefined ? {} : { value: result } }).where(where);
  return { result, replayed: false };
}

async function inTransaction<T>(ctx: Context, kind: TransactionScope['kind'], operation: string, run: (scope: TransactionScope) => Promise<T>): Promise<T> {
  const { database, scope } = contextInternals(ctx);
  if (scope) {
    if (scope.kind === 'query' && kind === 'command') {
      throw new TypeError(`Command ${operation} called inside query ${scope.operation}: a query never changes state`);
    }
    return run(scope);
  }
  const state = new Map<object, unknown>();
  const result = await database.transaction(tx => run({ kind, tx, operation, state }));
  const callbacks = state.get(AFTER_COMMIT) as AfterCommitCallback[] | undefined;
  for (const callback of callbacks ?? []) {
    try {
      await callback();
    }
    catch (error) {
      // The transaction has committed, so the command succeeded; what follows is best effort.
      console.error(`[huvela] after-commit work of ${operation} failed`, loggable(error));
    }
  }
  return result;
}

type AfterCommitCallback = () => void | Promise<void>;
/** The key of the after-commit callbacks in a transaction's state. */
const AFTER_COMMIT: object = Object.freeze({ name: 'afterCommit' });

/** Runs an independently fallible part of a command without leaking its writes, events or callbacks on rollback. */
export async function commandSavepoint<T>(ctx: CommandContext, body: (isolated: CommandContext) => Promise<T>): Promise<T> {
  const { scope } = contextInternals(ctx);
  if (!scope || scope.kind !== 'command') throw new TypeError('A command savepoint needs a command context');
  const state = new Map<object, unknown>();
  const result = await ctx.tx.transaction(async (tx) => {
    const isolated = bindContext<CommandContext>(ctx, { ...scope, tx, state }, { expectVersion: ctx.expectVersion });
    const value = await body(isolated);
    for (const check of commitChecks.values()) await check(isolated);
    return value;
  });
  for (const callback of (state.get(AFTER_COMMIT) as AfterCommitCallback[] | undefined) ?? []) afterCommit(ctx, callback);
  return result;
}

/**
 * Runs `callback` once the outermost transaction of `ctx` has committed, and never if it rolls
 * back: for work that must not happen before the data it needs is visible to others (the outbox
 * enqueues its wake-up job this way). The command waits for it before returning. A callback that
 * throws is logged and does not fail the command, which has already committed.
 */
export function afterCommit(ctx: CommandContext, callback: AfterCommitCallback): void {
  const { scope } = contextInternals(ctx);
  if (!scope || scope.kind !== 'command') throw new TypeError('afterCommit is called inside a command');
  const callbacks = (scope.state.get(AFTER_COMMIT) as AfterCommitCallback[] | undefined) ?? [];
  callbacks.push(callback);
  scope.state.set(AFTER_COMMIT, callbacks);
}

/**
 * Declares a command of a module's entry point. `run` receives a `CommandContext` (the request
 * context plus the transaction) and the input, which the route wrapper has already validated.
 *
 * ```ts
 * export const renameUnit = defineCommand('org.renameUnit', async (ctx, input: { id: Id; name: string }) => {
 *   const [unit] = await ctx.tx.select().from(orgUnit).where(...).for('update');
 *   ctx.expectVersion(unit.version);
 *   ...
 * });
 * ```
 */
export function defineCommand<I, O>(name: string, run: (ctx: CommandContext, input: I) => Promise<O>): Command<I, O> {
  assertOperationName(name);
  const command = async (ctx: Context, input: I, options: CommandOptions = {}): Promise<O> => {
    checkOptions(options);
    return inTransaction(ctx, 'command', name, async (scope) => {
      const outermost = contextInternals(ctx).scope === null;
      let versionChecked = false;
      const commandCtx = bindContext<CommandContext>(ctx, scope, {
        expectVersion(current) {
          versionChecked = true;
          const expected = options.expectedVersion;
          if (expected !== undefined && current !== expected) {
            throw new HuvelaError('version_conflict', { details: { expected, current } });
          }
        },
      });
      const { result, replayed } = await withIdempotency(commandCtx, name, input, options.idempotencyKey, async () => {
        const value = await run(commandCtx, input);
        if (options.expectedVersion !== undefined && !versionChecked) {
          throw new TypeError(`Command ${name} was given an expected version and never called ctx.expectVersion()`);
        }
        return value;
      });
      // A replay changed nothing, so there is nothing for the checks to verify.
      if (outermost && !replayed) {
        for (const check of commitChecks.values()) await check(commandCtx);
      }
      return result;
    });
  };
  return Object.freeze(Object.assign(command, { operation: name, kind: 'command' as const }));
}

/** Declares a query of a module's entry point; `run` receives the request context plus the transaction. */
export function defineQuery<I, O>(name: string, run: (ctx: OperationContext, input: I) => Promise<O>): Query<I, O> {
  assertOperationName(name);
  const query = async (ctx: Context, input: I): Promise<O> =>
    inTransaction(ctx, 'query', name, scope => run(bindContext<OperationContext>(ctx, scope, {}), input));
  return Object.freeze(Object.assign(query, { operation: name, kind: 'query' as const }));
}

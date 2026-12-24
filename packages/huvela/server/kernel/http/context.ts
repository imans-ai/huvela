/**
 * The request context (ADR 0010): what every operation receives. It is built once per request by
 * the route wrapper (or once per job, or by the test harness) and carries the Organization, the
 * actor, the clock, the Host seams and a correlation id. The database is not on it: an operation
 * reaches the database only through the transaction its runner opens (`operations.ts`).
 *
 * Other kernel modules hang their own per-request values on it as contributions, built lazily the
 * first time an operation asks and then kept for the rest of the request (the access context is
 * the first), and per-transaction state that their commit checks read.
 */
import type { AppDatabase, HostServerContext, JobsSeam, Organization, PermissionCode, StorageSeam } from '@imans/app-kit';
import type { AppJobContext, MachineCredential } from '@imans/app-kit/server';
import { HuvelaError } from '../errors';
import { randomId } from '../ids';
import { type Clock, systemClock } from '../time';
import { developmentToolsEnabled, isDemoLoad } from './demo-mode';

/** A signed-in Host User. */
export interface UserActor {
  readonly kind: 'user';
  readonly userId: string;
  readonly name: string;
}

/** A machine principal: an API key (which may act as a Host User) or a background job. */
export interface MachineActor {
  readonly kind: 'machine';
  readonly principalId: string;
  readonly label: string;
  readonly actsAsUserId?: string;
}

/** Who is acting. */
export type Actor = UserActor | MachineActor;

/**
 * Where a request came from, as the route wrapper read it: the client address (the first
 * `X-Forwarded-For` hop when a proxy sets one) and the `User-Agent` header. Contextual evidence
 * only (an Acceptance keeps them, hashed or bounded); never an authentication. Both are `null`
 * outside a request (a job, a test context).
 */
export interface RequestOrigin {
  readonly address: string | null;
  readonly userAgent: string | null;
}

const NO_ORIGIN: RequestOrigin = Object.freeze({ address: null, userAgent: null });

/** The transaction an operation runs in: the Drizzle SQL builder (`ctx.tx.select()...`). */
export type Transaction = Parameters<Parameters<AppDatabase['transaction']>[0]>[0];

export interface Context {
  /** The Organization of the Host session. Never taken from input. */
  readonly organization: Readonly<Organization>;
  readonly actor: Actor;
  /** The only source of "now" for operations (ADR 0013). */
  readonly clock: Clock;
  readonly storage: StorageSeam;
  readonly jobs: JobsSeam;
  /** Ties together the logs, audit events and outbox events of one request. */
  readonly correlationId: string;
  /** Where the request came from; both `null` outside a request. */
  readonly origin: RequestOrigin;
  /** The Host Permission check. The route wrapper already checked the route's own Permission. */
  can(permission: PermissionCode): boolean;
}

/** The context inside a query: the request context plus the transaction. */
export interface OperationContext extends Context {
  readonly tx: Transaction;
  /** Name of the outermost operation of the transaction (`<module>.<operation>`). */
  readonly operation: string;
}

/** The context inside a command. */
export interface CommandContext extends OperationContext {
  /**
   * Compares the aggregate's current version with the version the caller said it expects and
   * throws `version_conflict` when they differ. Does nothing when the caller stated none. A
   * command that was given an expected version must call it, or the runner refuses to commit.
   */
  expectVersion(current: number): void;
}

/** A value provided in place of a contribution's builder (the test harness, a development adapter). */
export interface Provision {
  readonly contribution: object;
  readonly value: unknown;
}

/** A per-request value another kernel module adds to the context. */
export interface Contribution<T> {
  readonly name: string;
  /** The value for this request, built the first time it is asked for. */
  of(ctx: OperationContext): T;
  /** Supplies the value instead of building it, for contexts made with `provide`. */
  provide(value: T): Provision;
}

/** State that lives as long as one transaction, shared by every operation inside it. */
export interface TransactionState<T> {
  readonly name: string;
  of(ctx: OperationContext): T;
}

export interface ContextInput {
  /** The Host context of the request (`getHostContext(event)`) or the harness's fake. */
  readonly host: Pick<HostServerContext, 'session' | 'database' | 'storage' | 'jobs'>;
  /** The machine credential the Host resolved for this request, if any. */
  readonly machine?: MachineCredential | null;
  readonly clock?: Clock;
  readonly correlationId?: string;
  /** Where the request came from (the route wrapper reads it). */
  readonly origin?: RequestOrigin;
  readonly provide?: readonly Provision[];
}

// ---------------------------------------------------------------------------------------------
// Hidden state: what the context carries that operations must not reach directly

interface RequestState {
  readonly database: AppDatabase;
  readonly provided: ReadonlyMap<object, unknown>;
  readonly built: Map<object, unknown>;
}

export interface TransactionScope {
  readonly kind: 'command' | 'query';
  readonly tx: Transaction;
  readonly operation: string;
  readonly state: Map<object, unknown>;
}

interface Internals {
  readonly request: RequestState;
  readonly scope: TransactionScope | null;
}

const internals = new WeakMap<object, Internals>();

function internalsOf(ctx: Context): Internals {
  const found = internals.get(ctx);
  if (!found) throw new TypeError('Not a Huvela context: build one with createContext() or the route wrapper');
  return found;
}

/** For the runner: the database and the transaction scope (if any) of a context. */
export function contextInternals(ctx: Context): { database: AppDatabase; scope: TransactionScope | null } {
  const { request, scope } = internalsOf(ctx);
  return { database: request.database, scope };
}

/** For the runner: a copy of `ctx` bound to a transaction scope, with the extra members given. */
export function bindContext<T extends OperationContext>(ctx: Context, scope: TransactionScope, extra: Omit<T, keyof OperationContext>): T {
  const { request } = internalsOf(ctx);
  const base: Context = {
    organization: ctx.organization,
    actor: ctx.actor,
    clock: ctx.clock,
    storage: ctx.storage,
    jobs: ctx.jobs,
    correlationId: ctx.correlationId,
    origin: ctx.origin,
    can: ctx.can,
  };
  const bound = Object.freeze({ ...base, tx: scope.tx, operation: scope.operation, ...extra }) as unknown as T;
  internals.set(bound, { request, scope });
  return bound;
}

// ---------------------------------------------------------------------------------------------
// Building a context

const CORRELATION_ID = /^[\w.:-]{8,128}$/;

/** A correlation id that is safe to log: the caller's if it is well-formed, else a new one. */
export function correlationIdFrom(candidate: string | null | undefined): string {
  return candidate && CORRELATION_ID.test(candidate) ? candidate : randomId();
}

function actorFor(session: HostServerContext['session'], machine: MachineCredential | null | undefined): Actor {
  if (machine) {
    return {
      kind: 'machine',
      principalId: machine.id,
      label: machine.label,
      ...(machine.actorUserId === undefined ? {} : { actsAsUserId: machine.actorUserId }),
    };
  }
  return { kind: 'user', userId: session.user.id, name: session.user.name };
}

function makeContext(fields: Context, request: RequestState): Context {
  const ctx = Object.freeze(fields);
  internals.set(ctx, { request, scope: null });
  return ctx;
}

function provisions(provide: readonly Provision[] | undefined): Map<object, unknown> {
  return new Map((provide ?? []).map(entry => [entry.contribution, entry.value]));
}

/**
 * A request context from a Host context. The route wrapper calls it for every request and the
 * test harness for every test context; operations never build one.
 */
export function createContext(input: ContextInput): Context {
  const { session, database, storage, jobs } = input.host;
  return makeContext({
    organization: Object.freeze({ ...session.organization, locales: [...session.organization.locales] }),
    actor: actorFor(session, input.machine),
    clock: input.clock ?? systemClock,
    storage,
    jobs,
    correlationId: correlationIdFrom(input.correlationId),
    origin: input.origin ? Object.freeze({ ...input.origin }) : NO_ORIGIN,
    can: permission => session.can(permission),
  }, { database: database.db, provided: provisions(input.provide), built: new Map() });
}

/** Keeps the authenticated actor and request state, with a narrower Permission check. */
export function withPermissionCheck(ctx: Context, can: Context['can']): Context {
  const copy = Object.freeze({ ...ctx, can });
  internals.set(copy, internalsOf(ctx));
  return copy;
}

/**
 * The context of a background job (`registerAppJobHandler`): the job's Organization, a machine
 * actor named after the job, and no Host Permissions (`can` is always false), because no session
 * stands behind a job.
 */
export function contextForJob(job: AppJobContext, options: { name: string; clock?: Clock; provide?: readonly Provision[] }): Context {
  return makeContext({
    organization: Object.freeze({ id: job.organizationId, name: '', locales: [] }),
    actor: { kind: 'machine', principalId: `job:${options.name}`, label: options.name },
    clock: options.clock ?? systemClock,
    storage: job.storage,
    jobs: job.jobs,
    correlationId: correlationIdFrom(`job-${job.id}`),
    origin: NO_ORIGIN,
    can: () => false,
  }, { database: job.database.db, provided: provisions(options.provide), built: new Map() });
}

/**
 * A copy of `ctx` whose operations read `clock` instead: the same request (its contributions and
 * provisions) and, inside an operation, the same transaction, so a command called with the copy
 * joins it and its commit checks run as usual. For the demo story's past (`server/demo`) and
 * tests; in production allowed only inside the demo load (ADR 0013).
 */
export function withClock<T extends Context>(ctx: T, clock: Clock): T {
  const found = internalsOf(ctx);
  if (!developmentToolsEnabled() && !isDemoLoad(found.scope?.operation)) throw new HuvelaError('unsupported', { message: 'A production context only changes clocks inside the demo load' });
  const copy: T = { ...ctx, clock };
  Object.freeze(copy);
  internals.set(copy, found);
  return copy;
}

/** Narrow authority captured by the enqueuer of a trusted job. Live Grants are built afresh. */
export function withJobAuthority<T extends OperationContext>(ctx: T, authority: { actorUserId: string; permissions: readonly PermissionCode[] }): T {
  if (ctx.actor.kind !== 'machine' || !ctx.actor.principalId.startsWith('job:') || ctx.actor.actsAsUserId) throw new TypeError('Job authority requires an unscoped job context');
  const found = internalsOf(ctx);
  const held = new Set(authority.permissions);
  const copy: T = { ...ctx, actor: Object.freeze({ ...ctx.actor, actsAsUserId: authority.actorUserId }), can: (permission: PermissionCode) => held.has(permission) };
  Object.freeze(copy);
  internals.set(copy, { request: { ...found.request, built: new Map() }, scope: found.scope });
  return copy;
}

/**
 * A copy of `ctx` acting as a demo user or Device, holding only the Host Permissions given (none
 * for a Device): inside an operation, the same transaction (a query or command called with the copy joins it and its
 * commit checks run as usual), but per-request values of its own, because the access context and
 * its like belong to whoever acts. For the demo story, whose seeds read as a persona would
 * (`server/demo`), and tests; in production allowed only inside the demo load.
 */
export function withActor<T extends Context>(ctx: T, actor: UserActor | (Omit<MachineActor, 'actsAsUserId'> & { principalId: `device:${string}` }), permissions: readonly PermissionCode[]): T {
  const found = internalsOf(ctx);
  const demoLoad = isDemoLoad(found.scope?.operation);
  if (!developmentToolsEnabled() && !demoLoad) throw new HuvelaError('unsupported', { message: 'A production context only changes actors inside the demo load' });
  if (actor.kind === 'machine' && !(demoLoad && actor.principalId.startsWith('device:'))) {
    throw new HuvelaError('unsupported', { message: 'A context can act as a device only inside the demo load' });
  }
  const held = new Set<string>(actor.kind === 'user' ? permissions : []);
  const acting: Actor = actor.kind === 'user' ? { kind: 'user', userId: actor.userId, name: actor.name } : { kind: 'machine', principalId: actor.principalId, label: actor.label };
  const copy: T = { ...ctx, actor: Object.freeze(acting), can: (permission: PermissionCode) => held.has(permission) };
  Object.freeze(copy);
  internals.set(copy, { request: { ...found.request, built: new Map() }, scope: found.scope });
  return copy;
}

// ---------------------------------------------------------------------------------------------
// Contributions and transaction state

/**
 * Declares a per-request value of another kernel module (the access context, the people port):
 * `build` runs the first time an operation of the request calls `of(ctx)`, inside that
 * operation's transaction, and the value is kept for the rest of the request. A value provided
 * when the context was made (`provide`) is used instead of building one. A rejected promise is
 * not kept. The value outlives the transaction it was built in, so it must not hold `ctx.tx`.
 */
export function defineContribution<T>(name: string, build: (ctx: OperationContext) => T): Contribution<T> {
  const contribution: Contribution<T> = {
    name,
    of(ctx) {
      const { request } = internalsOf(ctx);
      if (request.provided.has(contribution)) return request.provided.get(contribution) as T;
      if (request.built.has(contribution)) return request.built.get(contribution) as T;
      const value = build(ctx);
      request.built.set(contribution, value);
      if (value instanceof Promise) value.catch(() => request.built.delete(contribution));
      return value;
    },
    provide: value => ({ contribution, value }),
  };
  return Object.freeze(contribution);
}

/**
 * Declares state that lives as long as one transaction (what the audit module records while a
 * command runs, for its commit check to verify). `init` runs the first time it is asked for in a
 * transaction; every operation of that transaction sees the same value.
 */
export function defineTransactionState<T>(name: string, init: () => T): TransactionState<T> {
  const handle: TransactionState<T> = {
    name,
    of(ctx) {
      const { scope } = internalsOf(ctx);
      if (!scope) throw new TypeError(`${name} is transaction state: ask for it inside an operation`);
      if (!scope.state.has(handle)) scope.state.set(handle, init());
      return scope.state.get(handle) as T;
    },
  };
  return Object.freeze(handle);
}

/**
 * Scheduling, running and the jobs that wake the scheduler up (ADR 0012).
 *
 * - `schedule` and `cancel` write the `due_work` row in the caller's transaction, so the work
 *   exists if, and only if, the caller's change commits. Work due before the next tick also gets
 *   a wake-up job, enqueued after the commit.
 * - `runDue` runs every row that has fallen due. Each run is its own command: the row is locked
 *   (others skip it), its handler runs in that transaction and the row is marked done in it, so
 *   the handler's writes and the acknowledgement commit together. A handler that throws rolls its
 *   run back; the failure is then recorded in a second command with the next attempt's instant,
 *   or as failed after the last one.
 * - The hourly tick per Organization runs what is due, drains the outbox as a backstop, purges
 *   finished work and delivered events, and enqueues the next tick before doing anything else, so
 *   a failing sweep never breaks the chain.
 *   A request in an hour with no tick restarts a broken chain. Missed ticks are never replayed:
 *   after downtime one sweep runs each due row once, and its handler is told it runs late.
 */
import { type SQL, and, asc, eq, gt, inArray, lt, lte, notInArray, sql } from 'drizzle-orm';
import type { HostServerContext } from '@imans/app-kit';
import type { H3Event } from 'h3';
import { getHostContext, getMachineCredential, registerAppJobHandler } from '@imans/app-kit/server';
import { exemptFromAudit } from '../audit';
import { HuvelaError, loggable, summaryOf } from '../errors';
import { type CommandContext, type Context, type OperationContext, afterCommit, contextForJob, createContext, defineCommand, defineQuery, defineTransactionState } from '../http';
import { Id, type SubjectRef, subjectKinds } from '../ids';
import { drainOutbox, purgeDeliveredEvents } from '../outbox';
import { Duration } from '../quantities';
import { type Clock, Instant, systemClock } from '../time';
import {
  type DueAt, TICK_JOB, type Tick, WAKE_JOB, afterFailedAttempt, dueInstant, lateness, nextTickAfter, nextTickRun, secondsUntil, tickFor,
  wakeUpKey,
} from './domain/rules';
import { type WorkKind, type WorkPayload, assertDeclared, handlerOf } from './kinds';
import { type WorkState, dueWork } from './schema';

// ---------------------------------------------------------------------------------------------
// Scheduling

/** What the owning module states about the work. */
export interface ScheduleInput<P extends WorkPayload> {
  readonly subject: SubjectRef;
  /** The owning module's key for this work, unique per kind: scheduling it again replaces it. */
  readonly key: string;
  /**
   * When it falls due: an instant, or a local date (and time, by default the start of the day)
   * in the time zone of the Legal Entity or Establishment concerned.
   */
  readonly due: DueAt;
  readonly payload: P;
}

/** Due Work as the scheduler holds it. */
export interface ScheduledWork {
  readonly id: Id;
  readonly kind: string;
  readonly key: string;
  readonly dueAt: Instant;
  readonly status: WorkState;
}

const LONGEST_KEY = 200;

function assertInCommand(ctx: Context): asserts ctx is CommandContext {
  const candidate = ctx as Partial<CommandContext>;
  if (!candidate || !('tx' in candidate) || typeof candidate.expectVersion !== 'function') {
    throw new TypeError('Due Work is scheduled and cancelled inside a command, in its transaction');
  }
}

function keyOf(key: unknown): string {
  if (typeof key !== 'string' || key.length === 0 || key.length > LONGEST_KEY) {
    throw new HuvelaError('invalid_input', { message: `The key of Due Work is a text of 1 to ${LONGEST_KEY} characters` });
  }
  return key;
}

function view(row: typeof dueWork.$inferSelect): ScheduledWork {
  return { id: row.id, kind: row.kind, key: row.idempotencyKey, dueAt: row.dueAt, status: row.status };
}

/**
 * Schedules work of a Work Kind for a subject, in the caller's transaction: it runs once when it
 * falls due if, and only if, the transaction commits. Scheduling the same kind and key again
 * moves the work to the new instant and payload, and revives it if it was cancelled or given up;
 * work that has already run is left alone (and returned as done).
 */
export async function schedule<P extends WorkPayload>(ctx: CommandContext, kind: WorkKind<P>, input: ScheduleInput<P>): Promise<ScheduledWork> {
  assertInCommand(ctx);
  assertDeclared(kind as unknown as WorkKind<WorkPayload>);
  const subject: SubjectRef = { kind: subjectKinds.parse(input.subject.kind), id: Id.parse(input.subject.id) };
  const key = keyOf(input.key);
  const parsed = kind.payload.safeParse(input.payload);
  if (!parsed.success) {
    throw new HuvelaError('invalid_input', {
      message: `The payload of ${kind.name} does not match its schema`,
      details: { issues: parsed.error.issues.map(({ path, code, message }) => ({ path, code, message })) },
    });
  }
  const dueAt = dueInstant(input.due);
  const fields = {
    subjectKind: subject.kind,
    subjectId: subject.id,
    dueAt,
    payload: JSON.parse(JSON.stringify(parsed.data)) as Record<string, unknown>,
    status: 'scheduled' as const,
    attempts: 0,
    nextAttemptAt: null,
    lastError: null,
    settledAt: null,
  };
  const [written] = await ctx.tx.insert(dueWork)
    .values({ organizationId: ctx.organization.id, kind: kind.name, idempotencyKey: key, ...fields })
    .onConflictDoUpdate({
      target: [dueWork.organizationId, dueWork.kind, dueWork.idempotencyKey],
      set: fields,
      setWhere: sql`${dueWork.status} <> 'done'`,
    })
    .returning();
  if (written) {
    queueWakeUp(ctx, dueAt);
    return view(written);
  }
  const [done] = await ctx.tx.select().from(dueWork).where(and(
    eq(dueWork.organizationId, ctx.organization.id), eq(dueWork.kind, kind.name), eq(dueWork.idempotencyKey, key),
  ));
  return view(done!);
}

/**
 * Cancels scheduled work of a kind, in the caller's transaction. Returns whether there was
 * scheduled work to cancel (work that already ran, or was never scheduled, is not an error).
 */
export async function cancel(ctx: CommandContext, kind: WorkKind<WorkPayload>, input: { key: string }): Promise<boolean> {
  assertInCommand(ctx);
  assertDeclared(kind);
  const cancelled = await ctx.tx.update(dueWork)
    .set({ status: 'cancelled', settledAt: ctx.clock.now(), nextAttemptAt: null })
    .where(and(
      eq(dueWork.organizationId, ctx.organization.id), eq(dueWork.kind, kind.name), eq(dueWork.idempotencyKey, keyOf(input.key)),
      eq(dueWork.status, 'scheduled'),
    ))
    .returning({ id: dueWork.id });
  return cancelled.length > 0;
}

// ---------------------------------------------------------------------------------------------
// Wake-up jobs

const wakeUps = defineTransactionState('scheduler.wakeUps', () => ({ at: new Set<Instant>(), queued: false }));

/** Asks for a wake-up at `at` after the commit, unless a tick will run before it anyway. */
function queueWakeUp(ctx: CommandContext, at: Instant): void {
  if (Instant.isAfter(at, nextTickRun(ctx.organization.id, ctx.clock.now()))) return;
  const state = wakeUps.of(ctx);
  state.at.add(at);
  if (state.queued) return;
  state.queued = true;
  afterCommit(ctx, async () => {
    for (const instant of state.at) await enqueueWakeUp(ctx, instant);
  });
}

async function enqueue(ctx: Context, name: string, at: Instant, idempotencyKey: string): Promise<void> {
  try {
    await ctx.jobs.enqueue(name, {}, { delaySeconds: secondsUntil(ctx.clock.now(), at), idempotencyKey });
  }
  catch (error) {
    // A Host without a job runner runs no time-driven work (ADR 0012); screens still show what is
    // overdue, because "due" is also evaluated when read.
    console.warn(`[huvela] could not enqueue ${name} for ${at}; time-driven work waits for a job runner`, loggable(error));
  }
}

function enqueueWakeUp(ctx: Context, at: Instant): Promise<void> {
  return enqueue(ctx, WAKE_JOB, at, wakeUpKey(ctx.organization.id, at));
}

function enqueueTick(ctx: Context, tick: Tick): Promise<void> {
  return enqueue(ctx, TICK_JOB, tick.runAt, tick.idempotencyKey);
}

// ---------------------------------------------------------------------------------------------
// Running what is due

/** What one sweep did. */
export interface RunReport {
  readonly ran: number;
  /** Runs that failed and will be tried again. */
  readonly willRetry: number;
  /** Rows given up after their last attempt. */
  readonly gaveUp: number;
}

type Outcome = 'ran' | 'retry' | 'gave_up' | 'skipped';

const BATCH = 50;
const DEFAULT_LIMIT = 500;
const LONGEST_ERROR = 1000;

/** The instant a scheduled row is next due: its retry, or else its due instant. */
const nextDue = sql<Instant>`coalesce(${dueWork.nextAttemptAt}, ${dueWork.dueAt})`;

function dueNow(ctx: OperationContext): SQL {
  return and(
    eq(dueWork.organizationId, ctx.organization.id),
    eq(dueWork.status, 'scheduled'),
    lte(nextDue, ctx.clock.now()),
  )!;
}

const dueRows = defineQuery('scheduler.dueRows', async (ctx, input: { limit: number; skip: readonly Id[] }) => {
  const rows = await ctx.tx.select({ id: dueWork.id }).from(dueWork)
    .where(and(dueNow(ctx), input.skip.length > 0 ? notInArray(dueWork.id, [...input.skip]) : undefined))
    .orderBy(asc(nextDue), asc(dueWork.id))
    .limit(input.limit);
  return rows.map(row => row.id);
});

/** One run: the handler and the acknowledgement, in one transaction. */
const runOne = defineCommand('scheduler.run', async (ctx, input: { workId: Id }): Promise<Outcome> => {
  // The row's state is bookkeeping; what the handler changes records its own audit events.
  exemptFromAudit(ctx, { reason: 'scheduler run' });
  // Lock the row first (another sweep running it is skipped), then check it is still due.
  const [locked] = await ctx.tx.select({ id: dueWork.id }).from(dueWork)
    .where(and(eq(dueWork.organizationId, ctx.organization.id), eq(dueWork.id, input.workId), eq(dueWork.status, 'scheduled')))
    .for('update', { skipLocked: true });
  if (!locked) return 'skipped';
  const [row] = await ctx.tx.select().from(dueWork).where(and(dueNow(ctx), eq(dueWork.id, locked.id)));
  if (!row) return 'skipped'; // ran, cancelled or moved meanwhile
  const registered = handlerOf(row.kind);
  // A kind with no handler (a process older than the release that added it) fails this attempt
  // and is tried again later, by then perhaps on a process that knows it.
  if (!registered) throw new Error(`No handler is registered for Work Kind ${row.kind}`);
  const now = ctx.clock.now();
  await registered.handle(ctx, {
    id: row.id,
    kind: row.kind,
    key: row.idempotencyKey,
    subject: { kind: subjectKinds.parse(row.subjectKind), id: row.subjectId },
    dueAt: row.dueAt,
    payload: registered.kind.payload.parse(row.payload),
    attempt: row.attempts + 1,
    lateBy: lateness(row.dueAt, now),
  });
  // A handler that rescheduled its own key for another instant keeps the new schedule.
  await ctx.tx.update(dueWork)
    .set({ status: 'done', nextAttemptAt: null, lastError: null, settledAt: now })
    .where(and(eq(dueWork.id, row.id), eq(dueWork.status, 'scheduled'), eq(dueWork.dueAt, row.dueAt), eq(dueWork.attempts, row.attempts)));
  return 'ran';
});

/** After a failed run: when the next one is due, or giving up after the last. */
const recordFailure = defineCommand('scheduler.recordFailure', async (ctx, input: { workId: Id; error: string }): Promise<Outcome> => {
  exemptFromAudit(ctx, { reason: 'scheduler run' });
  const [row] = await ctx.tx.select().from(dueWork)
    .where(and(eq(dueWork.organizationId, ctx.organization.id), eq(dueWork.id, input.workId), eq(dueWork.status, 'scheduled')))
    .for('update');
  if (!row) return 'skipped';
  const attempts = row.attempts + 1;
  const now = ctx.clock.now();
  const next = afterFailedAttempt(attempts);
  if (next.giveUp) {
    await ctx.tx.update(dueWork)
      .set({ status: 'failed', attempts, lastError: input.error, nextAttemptAt: null, settledAt: now })
      .where(eq(dueWork.id, row.id));
  }
  else {
    const retryAt = Instant.plus(now, next.retryAfter);
    await ctx.tx.update(dueWork).set({ attempts, lastError: input.error, nextAttemptAt: retryAt }).where(eq(dueWork.id, row.id));
    queueWakeUp(ctx, retryAt);
  }
  console.warn(`[huvela] due work ${row.id} (${row.kind}) failed (attempt ${attempts}${next.giveUp ? ', giving up' : ''}): ${input.error}`);
  return next.giveUp ? 'gave_up' : 'retry';
});

function describeError(error: unknown): string {
  const text = summaryOf(error);
  return text.length > LONGEST_ERROR ? `${text.slice(0, LONGEST_ERROR - 1)}…` : text;
}

/** The earliest instant scheduled work falls due after now, if any. */
const earliestUpcoming = defineQuery('scheduler.earliestUpcoming', async (ctx): Promise<Instant | null> => {
  const [row] = await ctx.tx.select({ at: sql<Instant | null>`min(${nextDue})`.mapWith(dueWork.dueAt) }).from(dueWork)
    .where(and(eq(dueWork.organizationId, ctx.organization.id), eq(dueWork.status, 'scheduled'), gt(nextDue, ctx.clock.now())));
  return row?.at ?? null;
});

/**
 * Runs the Organization's Due Work that has fallen due, up to `limit` runs (500 by default), each
 * once, and asks for a wake-up when the next row falls due before the next tick. Called by the
 * wake-up jobs and the tick; it runs outside any operation, because each run is a transaction of
 * its own. Safe to run concurrently: a row being run is skipped by the others.
 */
export async function runDue(ctx: Context, options: { limit?: number } = {}): Promise<RunReport> {
  if ('tx' in ctx) throw new TypeError('runDue runs outside any operation: each run is a transaction of its own');
  const limit = options.limit ?? DEFAULT_LIMIT;
  const counts = { ran: 0, retry: 0, gave_up: 0, skipped: 0 };
  const attempted: Id[] = [];
  while (attempted.length < limit) {
    const due = await dueRows(ctx, { limit: Math.min(BATCH, limit - attempted.length), skip: attempted });
    if (due.length === 0) break;
    for (const workId of due) {
      attempted.push(workId);
      let outcome: Outcome;
      try {
        outcome = await runOne(ctx, { workId });
      }
      catch (error) {
        outcome = await recordFailure(ctx, { workId, error: describeError(error) });
      }
      counts[outcome] += 1;
    }
  }
  const now = ctx.clock.now();
  if (attempted.length >= limit && (await dueRows(ctx, { limit: 1, skip: attempted })).length > 0) {
    await enqueueWakeUp(ctx, now);
  }
  else {
    const at = await earliestUpcoming(ctx, undefined);
    if (at !== null && !Instant.isAfter(at, nextTickRun(ctx.organization.id, now))) await enqueueWakeUp(ctx, at);
  }
  return { ran: counts.ran, willRetry: counts.retry, gaveUp: counts.gave_up };
}

// ---------------------------------------------------------------------------------------------
// Work that gave up, and purging finished work

/** Due Work given up after its last attempt, as the governance screens list it. */
export interface FailedWork {
  readonly id: Id;
  readonly kind: string;
  readonly key: string;
  readonly subject: SubjectRef;
  readonly dueAt: Instant;
  readonly attempts: number;
  readonly lastError: string | null;
  readonly failedAt: Instant | null;
}

/** The Organization's Due Work given up after its last attempt, most recent first (100 by default, at most 500). */
export const failedDueWork = defineQuery('scheduler.failedWork', async (ctx, input: { limit?: number }): Promise<FailedWork[]> => {
  const rows = await ctx.tx.select().from(dueWork)
    .where(and(eq(dueWork.organizationId, ctx.organization.id), eq(dueWork.status, 'failed')))
    .orderBy(sql`${dueWork.settledAt} desc nulls last`, asc(dueWork.id))
    .limit(Math.min(Math.max(input.limit ?? 100, 1), 500));
  return rows.map(row => ({
    id: row.id,
    kind: row.kind,
    key: row.idempotencyKey,
    subject: { kind: subjectKinds.parse(row.subjectKind), id: row.subjectId },
    dueAt: row.dueAt,
    attempts: row.attempts,
    lastError: row.lastError,
    failedAt: row.settledAt,
  }));
});

/**
 * How long a row that ran or was cancelled is kept. While it is kept, scheduling its kind and key
 * again leaves work that ran alone; after that, the same key schedules new work. Rows given up stay
 * until scheduled again, so the governance screens can show them. The rows hold references only,
 * so they never go through the privacy kernel's disposal.
 */
const FINISHED_KEPT = Duration.hours(24 * 90);
const PURGE_BATCH = 1000;

/** Deletes up to a thousand of the Organization's rows that ran or were cancelled more than ninety days ago. */
const purgeFinishedWork = defineCommand('scheduler.purgeFinished', async (ctx): Promise<number> => {
  exemptFromAudit(ctx, { reason: 'scheduler purge of finished work' });
  const cutoff = Instant.minus(ctx.clock.now(), FINISHED_KEPT);
  const finished = ctx.tx.select({ id: dueWork.id }).from(dueWork)
    .where(and(eq(dueWork.organizationId, ctx.organization.id), inArray(dueWork.status, ['done', 'cancelled']), lt(dueWork.settledAt, cutoff)))
    .limit(PURGE_BATCH);
  const purged = await ctx.tx.delete(dueWork)
    .where(and(eq(dueWork.organizationId, ctx.organization.id), inArray(dueWork.id, finished)))
    .returning({ id: dueWork.id });
  return purged.length;
});

// ---------------------------------------------------------------------------------------------
// The tick

/**
 * One hourly tick: the next one first, so that a failing sweep never breaks the chain; then what
 * is due, the outbox as a backstop, and the purge of finished work and delivered events.
 */
const hourlyWork = new Map<string, (ctx: Context) => Promise<void>>();

/** A module can discover newly due work on each tick; its durable work still runs through schedule. */
export function registerHourlyWork(code: string, discover: (ctx: Context) => Promise<void>): void {
  hourlyWork.set(code, discover);
}

async function tick(ctx: Context): Promise<void> {
  await enqueueTick(ctx, nextTickAfter(ctx.organization.id, ctx.clock.now()));
  const failures: unknown[] = [];
  for (const discover of hourlyWork.values()) await discover(ctx).catch(error => void failures.push(error));
  await runDue(ctx).catch(error => void failures.push(error));
  await drainOutbox(ctx).catch(error => void failures.push(error));
  await purgeFinishedWork(ctx, undefined).catch(error => void failures.push(error));
  await purgeDeliveredEvents(ctx, undefined).catch(error => void failures.push(error));
  if (failures.length > 0) throw failures[0];
}

/** The tick each Organization was last ensured for in this process. */
const ensured = new Map<string, string>();

/**
 * Makes sure the Organization's tick for the current hour exists. Cheap after the first call of
 * an hour in a process, which is what makes it safe to call on every request: a restarted process
 * or a broken chain gets its tick back on the Organization's next request, and a tick that already
 * exists is not duplicated (one job per Organization and hour).
 */
export async function ensureTick(ctx: Context): Promise<void> {
  const current = tickFor(ctx.organization.id, ctx.clock.now());
  if (ensured.get(ctx.organization.id) === current.idempotencyKey) return;
  ensured.set(ctx.organization.id, current.idempotencyKey);
  await enqueueTick(ctx, current);
}

/**
 * Ensures the tick of the Organization behind a request; the Nitro plugin calls it after each
 * response. A request with no Host context (an anonymous one, or a path outside the Host's
 * guard) is ignored, and nothing it does fails the request. `clock` is for tests.
 */
export async function tickOnRequest(event: H3Event, options: { clock?: Clock } = {}): Promise<void> {
  try {
    let host: HostServerContext;
    try {
      host = getHostContext(event);
    }
    catch {
      return;
    }
    const clock = options.clock ?? systemClock;
    const organizationId = host.session.organization.id;
    if (ensured.get(organizationId) === tickFor(organizationId, clock.now()).idempotencyKey) return;
    await ensureTick(createContext({ host, machine: getMachineCredential(event), clock }));
  }
  catch (error) {
    console.warn('[huvela] could not ensure the scheduler tick', loggable(error));
  }
}

/**
 * Registers the tick and wake-up jobs with the Host's job runner; called from the composition
 * root. `clock` is for tests.
 */
export function registerSchedulerJobs(options: { clock?: Clock } = {}): void {
  const clock = options.clock ? { clock: options.clock } : {};
  registerAppJobHandler(TICK_JOB, async (job) => {
    await tick(contextForJob(job, { name: TICK_JOB, ...clock }));
  });
  registerAppJobHandler(WAKE_JOB, async (job) => {
    await runDue(contextForJob(job, { name: WAKE_JOB, ...clock }));
  });
}

/**
 * Publishing and delivery.
 *
 * - `publish` writes the event and one pending delivery per current subscriber in the caller's
 *   transaction, and queues a wake-up job for after the commit.
 * - `drainOutbox` delivers what is due. Each attempt is its own command: the delivery row is locked
 *   (others skip it), the subscriber runs in that transaction, and the row is marked delivered in
 *   it, so the reaction's own writes and the acknowledgement commit together. A subscriber that
 *   throws rolls its attempt back; the failure is then recorded in a second command with the
 *   next attempt's due instant, or as failed after the last one.
 * - A pending delivery waits while an earlier event of the same subject is still pending for the
 *   same subscriber, so each subscriber sees one subject's events in publication order. A
 *   delivery the outbox gave up on no longer holds the ones after it.
 */
import { type SQL, and, asc, eq, gte, inArray, isNull, lt, lte, ne, notInArray, or, sql } from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';
import { registerAppJobHandler } from '@imans/app-kit/server';
import { exemptFromAudit } from '../audit';
import { HuvelaError, loggable, summaryOf } from '../errors';
import { type CommandContext, type Context, type OperationContext, afterCommit, contextForJob, defineCommand, defineQuery, defineTransactionState } from '../http';
import { Id, type SubjectRef, newId, subjectKinds } from '../ids';
import { Duration } from '../quantities';
import { Instant } from '../time';
import { afterFailedAttempt } from './domain/rules';
import { type EventData, type EventType, type OutboxEvent, assertDeclared, findSubscriber, subscriberNames } from './events';
import { outboxDelivery, outboxEvent } from './schema';

/** The job that drains the outbox of one Organization. */
const DRAIN_JOB = 'huvela.outbox.drain';

/** What a publisher states; the rest of the envelope comes from the context. */
export interface PublishInput<D extends EventData> {
  readonly subject: SubjectRef;
  /** The Legal Entity the event belongs to, when it belongs to one. */
  readonly legalEntityId?: Id | null;
  /** When it happened, if not now. */
  readonly occurredAt?: Instant;
  readonly data: D;
}

const wakeUp = defineTransactionState('outbox.wakeUp', () => ({ queued: false }));

function assertInCommand(ctx: Context): asserts ctx is CommandContext {
  const candidate = ctx as Partial<CommandContext>;
  if (!candidate || !('tx' in candidate) || typeof candidate.expectVersion !== 'function') {
    throw new TypeError('An event is published inside a command, in its transaction');
  }
}

/**
 * Publishes an event in the caller's transaction: it is delivered to every subscriber of its type
 * if, and only if, the transaction commits. The data is checked against the event type's schema
 * and carries references only; an event is a reaction trigger, never an authorization or a
 * substitute for a constraint that must hold atomically.
 */
export async function publish<D extends EventData>(ctx: CommandContext, eventType: EventType<D>, input: PublishInput<D>): Promise<OutboxEvent<D>> {
  assertInCommand(ctx);
  assertDeclared(eventType as unknown as EventType<EventData>);
  const subject: SubjectRef = { kind: subjectKinds.parse(input.subject.kind), id: Id.parse(input.subject.id) };
  const parsed = eventType.data.safeParse(input.data);
  if (!parsed.success) {
    throw new HuvelaError('invalid_input', {
      message: `The data of ${eventType.type} does not match its schema`,
      details: { issues: parsed.error.issues.map(({ path, code, message }) => ({ path, code, message })) },
    });
  }
  const event: OutboxEvent<D> = {
    id: newId(),
    type: eventType.type,
    organizationId: ctx.organization.id,
    legalEntityId: input.legalEntityId === undefined || input.legalEntityId === null ? null : Id.parse(input.legalEntityId),
    occurredAt: input.occurredAt === undefined ? ctx.clock.now() : Instant.parse(input.occurredAt),
    subject,
    data: JSON.parse(JSON.stringify(parsed.data)) as D,
  };
  await ctx.tx.insert(outboxEvent).values({
    id: event.id,
    organizationId: event.organizationId,
    type: event.type,
    legalEntityId: event.legalEntityId,
    occurredAt: event.occurredAt,
    subjectKind: subject.kind,
    subjectId: subject.id,
    data: event.data,
    correlationId: ctx.correlationId,
  });
  const names = subscriberNames(event.type);
  if (names.length > 0) {
    await ctx.tx.insert(outboxDelivery).values(names.map(subscriber => ({
      organizationId: event.organizationId, eventId: event.id, subscriber, status: 'pending' as const, attempts: 0,
    })));
    const state = wakeUp.of(ctx);
    if (!state.queued) {
      state.queued = true;
      afterCommit(ctx, () => enqueueWakeUp(ctx));
    }
  }
  return event;
}

// ---------------------------------------------------------------------------------------------
// Delivery

/** What one drain did. */
export interface DrainReport {
  readonly delivered: number;
  /** Attempts that failed and will be tried again. */
  readonly willRetry: number;
  /** Deliveries given up after their last attempt (see `failedDeliveries`). */
  readonly gaveUp: number;
}

type Outcome = 'delivered' | 'retry' | 'gave_up' | 'skipped';

const BATCH = 50;
const DEFAULT_LIMIT = 500;
const LONGEST_ERROR = 1000;

const earlierDelivery = alias(outboxDelivery, 'earlier_delivery');
const earlierEvent = alias(outboxEvent, 'earlier_event');

/** The delivery waits behind an earlier pending event of the same subject for the same subscriber. */
function heldBack(ctx: OperationContext): SQL {
  const earlier = ctx.tx.select({ one: sql`1` }).from(earlierDelivery)
    .innerJoin(earlierEvent, and(eq(earlierEvent.organizationId, earlierDelivery.organizationId), eq(earlierEvent.id, earlierDelivery.eventId)))
    .where(and(
      eq(earlierDelivery.organizationId, outboxDelivery.organizationId),
      eq(earlierDelivery.subscriber, outboxDelivery.subscriber),
      eq(earlierDelivery.status, 'pending'),
      eq(earlierEvent.subjectKind, outboxEvent.subjectKind),
      eq(earlierEvent.subjectId, outboxEvent.subjectId),
      lt(earlierEvent.id, outboxEvent.id),
    ));
  return sql`exists (${earlier})`;
}

function dueNow(ctx: OperationContext): SQL {
  return and(
    eq(outboxDelivery.organizationId, ctx.organization.id),
    eq(outboxDelivery.status, 'pending'),
    or(isNull(outboxDelivery.nextAttemptAt), lte(outboxDelivery.nextAttemptAt, ctx.clock.now())),
    sql`not ${heldBack(ctx)}`,
  )!;
}

const joinEvent = and(eq(outboxEvent.organizationId, outboxDelivery.organizationId), eq(outboxEvent.id, outboxDelivery.eventId));

const dueDeliveries = defineQuery('outbox.dueDeliveries', async (ctx, input: { limit: number; skip: readonly Id[] }) => {
  const rows = await ctx.tx.select({ id: outboxDelivery.id }).from(outboxDelivery)
    .innerJoin(outboxEvent, joinEvent)
    .where(and(dueNow(ctx), input.skip.length > 0 ? notInArray(outboxDelivery.id, [...input.skip]) : undefined))
    .orderBy(asc(outboxEvent.id), asc(outboxDelivery.subscriber))
    .limit(input.limit);
  return rows.map(row => row.id);
});

/** One attempt: the subscriber's reaction and the acknowledgement, in one transaction. */
const deliver = defineCommand('outbox.deliver', async (ctx, input: { deliveryId: Id }): Promise<Outcome> => {
  // Delivery state is bookkeeping; what a subscriber does records its own audit events.
  exemptFromAudit(ctx, { reason: 'outbox delivery' });
  // Lock the row first (another drain attempting it is skipped), then check it is still due.
  const [locked] = await ctx.tx.select({ id: outboxDelivery.id }).from(outboxDelivery)
    .where(and(eq(outboxDelivery.organizationId, ctx.organization.id), eq(outboxDelivery.id, input.deliveryId), eq(outboxDelivery.status, 'pending')))
    .for('update', { skipLocked: true });
  if (!locked) return 'skipped';
  const [row] = await ctx.tx.select({ delivery: outboxDelivery, event: outboxEvent }).from(outboxDelivery)
    .innerJoin(outboxEvent, joinEvent)
    .where(and(dueNow(ctx), eq(outboxDelivery.id, locked.id)));
  if (!row) return 'skipped'; // delivered meanwhile, not due yet, or held back by an earlier event
  const { delivery, event } = row;
  const now = ctx.clock.now();
  const registered = findSubscriber(event.type, delivery.subscriber);
  if (!registered) {
    // The subscriber was removed in a later release: nothing will ever take this delivery.
    await ctx.tx.update(outboxDelivery)
      .set({ status: 'failed', lastError: `No subscriber ${delivery.subscriber} is registered for ${event.type} any more`, settledAt: now })
      .where(eq(outboxDelivery.id, delivery.id));
    return 'gave_up';
  }
  const envelope: OutboxEvent = {
    id: event.id,
    type: event.type,
    organizationId: event.organizationId,
    legalEntityId: event.legalEntityId,
    occurredAt: event.occurredAt,
    subject: { kind: subjectKinds.parse(event.subjectKind), id: event.subjectId },
    data: registered.eventType.data.parse(event.data),
  };
  await registered.subscriber.handle(ctx, envelope);
  await ctx.tx.update(outboxDelivery)
    .set({ status: 'delivered', attempts: delivery.attempts + 1, nextAttemptAt: null, lastError: null, settledAt: now })
    .where(eq(outboxDelivery.id, delivery.id));
  return 'delivered';
});

/** After a failed attempt: when the next one is due, or giving up after the last. */
const recordFailure = defineCommand('outbox.recordFailure', async (ctx, input: { deliveryId: Id; error: string }): Promise<Outcome> => {
  exemptFromAudit(ctx, { reason: 'outbox delivery' });
  const [delivery] = await ctx.tx.select().from(outboxDelivery)
    .where(and(eq(outboxDelivery.organizationId, ctx.organization.id), eq(outboxDelivery.id, input.deliveryId), eq(outboxDelivery.status, 'pending')))
    .for('update');
  if (!delivery) return 'skipped';
  const attempts = delivery.attempts + 1;
  const now = ctx.clock.now();
  const next = afterFailedAttempt(attempts);
  await ctx.tx.update(outboxDelivery)
    .set(next.giveUp
      ? { status: 'failed', attempts, lastError: input.error, nextAttemptAt: null, settledAt: now }
      : { attempts, lastError: input.error, nextAttemptAt: Instant.plus(now, next.retryAfter) })
    .where(eq(outboxDelivery.id, delivery.id));
  console.warn(`[huvela] outbox delivery ${delivery.id} to ${delivery.subscriber} failed (attempt ${attempts}${next.giveUp ? ', giving up' : ''}): ${input.error}`);
  return next.giveUp ? 'gave_up' : 'retry';
});

function describeError(error: unknown): string {
  const text = summaryOf(error);
  return text.length > LONGEST_ERROR ? `${text.slice(0, LONGEST_ERROR - 1)}…` : text;
}

const nextRetry = defineQuery('outbox.nextRetry', async (ctx): Promise<Instant | null> => {
  const [row] = await ctx.tx.select({ at: sql<Instant | null>`min(${outboxDelivery.nextAttemptAt})`.mapWith(outboxDelivery.nextAttemptAt) })
    .from(outboxDelivery)
    .where(and(eq(outboxDelivery.organizationId, ctx.organization.id), eq(outboxDelivery.status, 'pending')));
  return row?.at ?? null;
});

async function enqueueWakeUp(ctx: Context, at?: Instant): Promise<void> {
  try {
    if (at === undefined) {
      await ctx.jobs.enqueue(DRAIN_JOB, {});
      return;
    }
    const delaySeconds = Math.max(1, Instant.durationBetween(ctx.clock.now(), at).toSeconds());
    await ctx.jobs.enqueue(DRAIN_JOB, {}, { delaySeconds, idempotencyKey: `outbox:${ctx.organization.id}:${at}` });
  }
  catch (error) {
    // A Host without a job runner: the scheduler's tick drains the outbox instead.
    console.warn(`[huvela] could not enqueue ${DRAIN_JOB}; the scheduler's tick will drain the outbox`, loggable(error));
  }
}

/**
 * Delivers the Organization's due deliveries, up to `limit` attempts (500 by default), and queues
 * the next wake-up: at once when it stopped at the limit, or when the earliest retry falls due.
 * Called by the wake-up job and by the scheduler's tick; it runs outside any operation, because
 * each attempt is a transaction of its own. Safe to run concurrently: a delivery being attempted
 * is skipped by the others.
 */
export async function drainOutbox(ctx: Context, options: { limit?: number } = {}): Promise<DrainReport> {
  if ('tx' in ctx) throw new TypeError('drainOutbox runs outside any operation: each delivery is a transaction of its own');
  const limit = options.limit ?? DEFAULT_LIMIT;
  const counts = { delivered: 0, retry: 0, gave_up: 0, skipped: 0 };
  const attempted: Id[] = [];
  while (attempted.length < limit) {
    const due = await dueDeliveries(ctx, { limit: Math.min(BATCH, limit - attempted.length), skip: attempted });
    if (due.length === 0) break;
    for (const deliveryId of due) {
      attempted.push(deliveryId);
      let outcome: Outcome;
      try {
        outcome = await deliver(ctx, { deliveryId });
      }
      catch (error) {
        outcome = await recordFailure(ctx, { deliveryId, error: describeError(error) });
      }
      counts[outcome] += 1;
    }
  }
  if (attempted.length >= limit && (await dueDeliveries(ctx, { limit: 1, skip: attempted })).length > 0) {
    await enqueueWakeUp(ctx);
  }
  else {
    const at = await nextRetry(ctx, undefined);
    if (at !== null && Instant.compare(at, ctx.clock.now()) > 0) await enqueueWakeUp(ctx, at);
  }
  return { delivered: counts.delivered, willRetry: counts.retry, gaveUp: counts.gave_up };
}

// ---------------------------------------------------------------------------------------------
// Failures

/** A delivery the outbox gave up on. */
export interface FailedDelivery {
  readonly deliveryId: Id;
  readonly eventId: Id;
  readonly type: string;
  readonly subject: SubjectRef;
  readonly occurredAt: Instant;
  readonly subscriber: string;
  readonly attempts: number;
  readonly lastError: string | null;
  readonly failedAt: Instant | null;
}

/** The Organization's deliveries the outbox gave up on, most recent first (for the governance screens). */
export const failedDeliveries = defineQuery('outbox.failedDeliveries', async (ctx, input: { limit?: number }): Promise<FailedDelivery[]> => {
  const rows = await ctx.tx.select({ delivery: outboxDelivery, event: outboxEvent }).from(outboxDelivery)
    .innerJoin(outboxEvent, joinEvent)
    .where(and(eq(outboxDelivery.organizationId, ctx.organization.id), eq(outboxDelivery.status, 'failed')))
    .orderBy(sql`${outboxDelivery.settledAt} desc nulls last`, asc(outboxDelivery.id))
    .limit(Math.min(Math.max(input.limit ?? 100, 1), 500));
  return rows.map(({ delivery, event }) => ({
    deliveryId: delivery.id,
    eventId: event.id,
    type: event.type,
    subject: { kind: event.subjectKind as SubjectRef['kind'], id: event.subjectId },
    occurredAt: event.occurredAt,
    subscriber: delivery.subscriber,
    attempts: delivery.attempts,
    lastError: delivery.lastError,
    failedAt: delivery.settledAt,
  }));
});

// ---------------------------------------------------------------------------------------------
// Purging what was delivered

/**
 * How long a delivered event is kept after its last delivery: long enough to follow a reaction
 * back to its cause in the logs. The rows hold references only, so they never go through the
 * privacy kernel's disposal.
 */
const DELIVERED_KEPT = Duration.hours(24 * 30);
const PURGE_BATCH = 1000;

/**
 * Deletes the Organization's events whose every delivery was delivered more than thirty days ago,
 * with their deliveries, up to a thousand events a run (the scheduler's hourly tick calls it). An
 * event with a pending or failed delivery stays; one that had no subscriber goes thirty days after
 * it occurred. Returns how many events it deleted.
 */
export const purgeDeliveredEvents = defineCommand('outbox.purgeDelivered', async (ctx): Promise<number> => {
  exemptFromAudit(ctx, { reason: 'outbox purge of delivered events' });
  const cutoff = Instant.minus(ctx.clock.now(), DELIVERED_KEPT);
  const ofEvent = and(eq(outboxDelivery.organizationId, outboxEvent.organizationId), eq(outboxDelivery.eventId, outboxEvent.id));
  const unfinished = ctx.tx.select({ one: sql`1` }).from(outboxDelivery).where(and(
    ofEvent,
    or(ne(outboxDelivery.status, 'delivered'), isNull(outboxDelivery.settledAt), gte(outboxDelivery.settledAt, cutoff)),
  ));
  const anyDelivery = ctx.tx.select({ one: sql`1` }).from(outboxDelivery).where(ofEvent);
  const events = await ctx.tx.select({ id: outboxEvent.id }).from(outboxEvent)
    .where(and(
      eq(outboxEvent.organizationId, ctx.organization.id),
      sql`not exists (${unfinished})`,
      or(sql`exists (${anyDelivery})`, lt(outboxEvent.occurredAt, cutoff)),
    ))
    .orderBy(asc(outboxEvent.id))
    .limit(PURGE_BATCH);
  if (events.length === 0) return 0;
  const ids = events.map(event => event.id);
  await ctx.tx.delete(outboxDelivery).where(and(eq(outboxDelivery.organizationId, ctx.organization.id), inArray(outboxDelivery.eventId, ids)));
  await ctx.tx.delete(outboxEvent).where(and(eq(outboxEvent.organizationId, ctx.organization.id), inArray(outboxEvent.id, ids)));
  return ids.length;
});

// ---------------------------------------------------------------------------------------------
// The wake-up job

/** Registers the wake-up job's handler with the Host's job runner; called from the composition root. */
export function registerOutboxJobs(): void {
  registerAppJobHandler(DRAIN_JOB, async (job) => {
    await drainOutbox(contextForJob(job, { name: DRAIN_JOB }));
  });
}

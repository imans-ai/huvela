/**
 * The scheduler, through its entry point on the in-memory database with the harness clock and jobs
 * fake: due work runs once, cancelled work never, failures are retried with an attempt count, ticks
 * collapse per Organization and hour, a gap of days is swept once and reported late, a broken tick
 * chain is restarted by the next request, and the tick drains the outbox.
 */
import { type H3Event, eventHandler } from 'h3';
import { afterEach, describe, expect, it } from 'vitest';
import { z } from 'zod';
import { defineCommand, defineQuery } from '../../../server/kernel/http';
import { Id, defineSubjectKind, deterministicId, subjectKinds } from '../../../server/kernel/ids';
import { type OutboxEvent, defineEventType, publish, subscribe } from '../../../server/kernel/outbox';
import { Duration } from '../../../server/kernel/quantities';
import {
  type DueAt, type DueWork, cancel, defineWorkKind, ensureTick, failedDueWork, registerSchedulerJobs, registerWorkHandler, runDue, schedule,
  tickOnRequest,
} from '../../../server/kernel/scheduler';
import { tickFor } from '../../../server/kernel/scheduler/domain/rules';
import { Instant, LocalDate, LocalTime, TimeZone, manualClock } from '../../../server/kernel/time';
import { TEST_NOW, type TestContext, createTestContext, recordTestAuditEvent } from '../../support';

const TICK = 'huvela.scheduler.tick';
const WAKE = 'huvela.scheduler.wake';

const request = subjectKinds.register(defineSubjectKind('scheduler_test_request'), 'scheduler-test');
const remind = defineWorkKind('scheduler-test.remind', z.object({ requestId: Id.schema }));
const expire = defineWorkKind('scheduler-test.expire', z.object({ requestId: Id.schema }));

const requestA = deterministicId('scheduler-test', 'request-a');
const requestB = deterministicId('scheduler-test', 'request-b');

/** A command of the owning module that schedules its work in its own transaction. */
const plan = defineCommand('scheduler-test.plan', async (ctx, input: { key: string; due: DueAt; requestId?: Id; fail?: boolean }) => {
  const requestId = input.requestId ?? requestA;
  const work = await schedule(ctx, remind, { subject: { kind: request, id: requestId }, key: input.key, due: input.due, payload: { requestId } });
  await recordTestAuditEvent(ctx);
  if (input.fail) throw new Error('the command failed after scheduling');
  return work;
});
const drop = defineCommand('scheduler-test.drop', async (ctx, input: { key: string }) => {
  await recordTestAuditEvent(ctx);
  return cancel(ctx, remind, input);
});

const cleanups: (() => void)[] = [];
afterEach(() => cleanups.splice(0).forEach(cleanup => cleanup()));

/** Registers a handler for `remind` that records what it was given. */
function recordRuns(react?: (work: DueWork<{ requestId: Id }>) => void): DueWork<{ requestId: Id }>[] {
  const runs: DueWork<{ requestId: Id }>[] = [];
  cleanups.push(registerWorkHandler(remind, async (_ctx, work) => {
    runs.push(work);
    react?.(work);
  }));
  return runs;
}

const ticksIn = (t: TestContext) => t.jobs.history.filter(job => job.name === TICK).map(job => job.idempotencyKey);
const minutes = (n: number) => Duration.minutes(n);

describe('scheduling', () => {
  it('runs due work once, when it falls due, with what it was scheduled with', async () => {
    const clock = manualClock(TEST_NOW);
    const t = await createTestContext({ clock });
    const runs = recordRuns();
    const due = Instant.plus(TEST_NOW, Duration.hours(3));

    const work = await plan(t.ctx, { key: 'request-a:reminder', due });
    expect(work).toEqual({ id: expect.any(String), kind: 'scheduler-test.remind', key: 'request-a:reminder', dueAt: due, status: 'scheduled' });

    expect(await runDue(t.ctx)).toEqual({ ran: 0, willRetry: 0, gaveUp: 0 });
    clock.advance(Duration.hours(3));
    expect(await runDue(t.ctx)).toEqual({ ran: 1, willRetry: 0, gaveUp: 0 });
    expect(await runDue(t.ctx)).toEqual({ ran: 0, willRetry: 0, gaveUp: 0 });

    expect(runs).toHaveLength(1);
    expect(runs[0]).toMatchObject({
      id: work.id,
      kind: 'scheduler-test.remind',
      key: 'request-a:reminder',
      subject: { kind: 'scheduler_test_request', id: requestA },
      dueAt: due,
      payload: { requestId: requestA },
      attempt: 1,
      lateBy: null,
    });
  });

  it('never runs work whose command rolled back', async () => {
    const t = await createTestContext();
    const runs = recordRuns();
    await expect(plan(t.ctx, { key: 'k', due: TEST_NOW, fail: true })).rejects.toThrow(/failed after scheduling/);
    expect(await runDue(t.ctx)).toEqual({ ran: 0, willRetry: 0, gaveUp: 0 });
    expect(runs).toEqual([]);
    expect(t.jobs.pending).toEqual([]);
  });

  it('never runs cancelled work', async () => {
    const clock = manualClock(TEST_NOW);
    const t = await createTestContext({ clock });
    const runs = recordRuns();
    await plan(t.ctx, { key: 'k', due: Instant.plus(TEST_NOW, minutes(30)) });

    expect(await drop(t.ctx, { key: 'k' })).toBe(true);
    expect(await drop(t.ctx, { key: 'k' })).toBe(false);
    expect(await drop(t.ctx, { key: 'never-scheduled' })).toBe(false);
    clock.advance(Duration.hours(1));
    expect(await runDue(t.ctx)).toEqual({ ran: 0, willRetry: 0, gaveUp: 0 });
    expect(runs).toEqual([]);
  });

  it('keeps one row per kind and key: scheduling again moves it, and work that ran stays done', async () => {
    const clock = manualClock(TEST_NOW);
    const t = await createTestContext({ clock });
    const runs = recordRuns();
    const first = await plan(t.ctx, { key: 'k', due: Instant.plus(TEST_NOW, minutes(10)) });
    const moved = await plan(t.ctx, { key: 'k', due: Instant.plus(TEST_NOW, Duration.hours(2)) });
    expect(moved.id).toBe(first.id);

    clock.advance(Duration.hours(1));
    expect(await runDue(t.ctx)).toEqual({ ran: 0, willRetry: 0, gaveUp: 0 });
    clock.advance(Duration.hours(1));
    expect(await runDue(t.ctx)).toEqual({ ran: 1, willRetry: 0, gaveUp: 0 });

    const again = await plan(t.ctx, { key: 'k', due: Instant.plus(clock.now(), minutes(10)) });
    expect(again).toMatchObject({ id: first.id, status: 'done' });
    clock.advance(Duration.hours(1));
    expect(await runDue(t.ctx)).toEqual({ ran: 0, willRetry: 0, gaveUp: 0 });
    expect(runs).toHaveLength(1);

    // A cancelled one is revived.
    await plan(t.ctx, { key: 'other', due: clock.now() });
    await drop(t.ctx, { key: 'other' });
    expect(await plan(t.ctx, { key: 'other', due: clock.now() })).toMatchObject({ status: 'scheduled' });
    expect(await runDue(t.ctx)).toEqual({ ran: 1, willRetry: 0, gaveUp: 0 });
  });

  it('evaluates a local due date in the time zone of the place concerned', async () => {
    const t = await createTestContext();
    const date = LocalDate.parse('2026-11-20');
    const inManaus = await plan(t.ctx, { key: 'manaus', due: { date, timeZone: TimeZone.parse('America/Manaus') } });
    const inLisbon = await plan(t.ctx, { key: 'lisbon', due: { date, time: LocalTime.parse('09:00'), timeZone: TimeZone.parse('Europe/Lisbon') } });
    expect(inManaus.dueAt).toBe('2026-11-20T04:00:00.000Z');
    expect(inLisbon.dueAt).toBe('2026-11-20T09:00:00.000Z');
  });

  it('refuses a payload that does not match the kind, an unregistered subject kind, an empty key, and a call outside a command', async () => {
    const t = await createTestContext();
    const raw = defineCommand('scheduler-test.raw', async (ctx, input: { kind: string; key: string; payload: unknown }) => {
      await recordTestAuditEvent(ctx);
      return schedule(ctx, remind, { subject: { kind: input.kind as never, id: requestA }, key: input.key, due: TEST_NOW, payload: input.payload as never });
    });
    await expect(raw(t.ctx, { kind: 'scheduler_test_request', key: 'k', payload: { requestId: 'nope' } })).rejects.toMatchObject({ code: 'invalid_input' });
    await expect(raw(t.ctx, { kind: 'nobody_registered_this', key: 'k', payload: { requestId: requestA } })).rejects.toMatchObject({ code: 'invalid_input' });
    await expect(raw(t.ctx, { kind: 'scheduler_test_request', key: '', payload: { requestId: requestA } })).rejects.toMatchObject({ code: 'invalid_input' });

    const read = defineQuery('scheduler-test.read', async ctx =>
      schedule(ctx as never, remind, { subject: { kind: request, id: requestA }, key: 'k', due: TEST_NOW, payload: { requestId: requestA } }));
    await expect(read(t.ctx, {})).rejects.toThrow(/inside a command/);
    expect(() => defineWorkKind('remind', z.object({}))).toThrow(/<module>\.<name>/);
  });

  it('keeps one Organization\'s work away from another\'s sweep', async () => {
    const t = await createTestContext();
    const other = await t.otherOrganization();
    const runs = recordRuns();
    await plan(t.ctx, { key: 'k', due: TEST_NOW });
    expect(await runDue(other.ctx)).toEqual({ ran: 0, willRetry: 0, gaveUp: 0 });
    expect(await runDue(t.ctx)).toEqual({ ran: 1, willRetry: 0, gaveUp: 0 });
    expect(runs).toHaveLength(1);
  });

  it('commits what the handler writes with the run, and lets it schedule follow-up work', async () => {
    const clock = manualClock(TEST_NOW);
    const t = await createTestContext({ clock });
    const expired: Id[] = [];
    cleanups.push(registerWorkHandler(expire, async (_ctx, work) => void expired.push(work.payload.requestId)));
    cleanups.push(registerWorkHandler(remind, async (ctx, work) => {
      await schedule(ctx, expire, { subject: work.subject, key: `${work.key}:expiry`, due: Instant.plus(ctx.clock.now(), Duration.hours(1)), payload: work.payload });
    }));
    await plan(t.ctx, { key: 'k', due: TEST_NOW });
    expect(await runDue(t.ctx)).toEqual({ ran: 1, willRetry: 0, gaveUp: 0 });
    clock.advance(Duration.hours(1));
    expect(await runDue(t.ctx)).toEqual({ ran: 1, willRetry: 0, gaveUp: 0 });
    expect(expired).toEqual([requestA]);
  });
});

describe('failing handlers', () => {
  it('are retried later with an attempt count, and roll back what the failed run wrote', async () => {
    const clock = manualClock(TEST_NOW);
    const t = await createTestContext({ clock });
    const attempts: number[] = [];
    const followUps: string[] = [];
    cleanups.push(registerWorkHandler(expire, async (_ctx, work) => void followUps.push(work.key)));
    cleanups.push(registerWorkHandler(remind, async (ctx, work) => {
      attempts.push(work.attempt);
      await schedule(ctx, expire, { subject: work.subject, key: `follow-up-${work.attempt}`, due: ctx.clock.now(), payload: work.payload });
      if (work.attempt < 3) throw new Error('downstream is unavailable');
    }));

    await plan(t.ctx, { key: 'k', due: TEST_NOW });
    expect(await runDue(t.ctx)).toEqual({ ran: 0, willRetry: 1, gaveUp: 0 });
    expect(await runDue(t.ctx)).toEqual({ ran: 0, willRetry: 0, gaveUp: 0 }); // the first retry waits a minute
    clock.advance(Duration.seconds(60));
    expect(await runDue(t.ctx)).toEqual({ ran: 0, willRetry: 1, gaveUp: 0 });
    clock.advance(Duration.seconds(120));
    expect(await runDue(t.ctx)).toEqual({ ran: 2, willRetry: 0, gaveUp: 0 }); // the run and its follow-up
    expect(attempts).toEqual([1, 2, 3]);
    expect(followUps).toEqual(['follow-up-3']); // the failed runs' writes were rolled back
  });

  it('are given up after the last attempt, and can be scheduled again', async () => {
    const clock = manualClock(TEST_NOW);
    const t = await createTestContext({ clock });
    cleanups.push(registerWorkHandler(remind, async () => {
      throw new Error('always broken');
    }));
    await plan(t.ctx, { key: 'k', due: TEST_NOW });

    const outcomes: string[] = [];
    for (let attempt = 1; attempt <= 10; attempt += 1) {
      const report = await runDue(t.ctx);
      outcomes.push(report.gaveUp ? 'gave up' : report.willRetry ? 'retry' : 'nothing');
      clock.advance(Duration.hours(1));
    }
    expect(outcomes).toEqual([...Array<string>(9).fill('retry'), 'gave up']);
    expect(await runDue(t.ctx)).toEqual({ ran: 0, willRetry: 0, gaveUp: 0 });
    expect(await plan(t.ctx, { key: 'k', due: clock.now() })).toMatchObject({ status: 'scheduled' });
  });

  it('include a kind with no handler, which is tried again later', async () => {
    const clock = manualClock(TEST_NOW);
    const t = await createTestContext({ clock });
    await plan(t.ctx, { key: 'k', due: TEST_NOW });
    expect(await runDue(t.ctx)).toEqual({ ran: 0, willRetry: 1, gaveUp: 0 });
    const runs = recordRuns();
    clock.advance(Duration.seconds(60));
    expect(await runDue(t.ctx)).toEqual({ ran: 1, willRetry: 0, gaveUp: 0 });
    expect(runs[0]?.attempt).toBe(2);
  });
});

describe('wake-up jobs', () => {
  it('are enqueued after commit for work due before the next tick, and run it', async () => {
    const organization = 'org-scheduler-wake';
    // Just after this hour's tick ran: the next tick is an hour away.
    const clock = manualClock(Instant.plus(tickFor(organization, TEST_NOW).runAt, Duration.seconds(1)));
    const t = await createTestContext({ clock, organization });
    registerSchedulerJobs({ clock });
    const runs = recordRuns();
    const soon = Instant.plus(clock.now(), minutes(20));
    const later = Instant.plus(clock.now(), minutes(40));

    const both = defineCommand('scheduler-test.planTwo', async (ctx) => {
      await plan(ctx, { key: 'a', due: soon });
      await plan(ctx, { key: 'b', due: later, requestId: requestB });
      await plan(ctx, { key: 'c', due: Instant.plus(clock.now(), Duration.hours(5)) });
    });
    await both(t.ctx, {});
    expect(t.jobs.pending.map(({ name, delaySeconds }) => ({ name, delaySeconds }))).toEqual([
      { name: WAKE, delaySeconds: 20 * 60 },
      { name: WAKE, delaySeconds: 40 * 60 },
    ]);

    clock.advance(minutes(20));
    await t.jobs.run();
    expect(runs.map(run => run.key)).toEqual(['a']); // b is not due yet when the fake runs its job early
    clock.advance(minutes(20));
    await runDue(t.ctx);
    expect(runs.map(run => run.key)).toEqual(['a', 'b']);
  });
});

describe('the tick', () => {
  it('collapses two ticks for the same Organization and hour into one job', async () => {
    const clock = manualClock(Instant.parse('2026-11-14T11:30:00.000Z'));
    const t = await createTestContext({ clock });
    registerSchedulerJobs({ clock });
    const runs = recordRuns();
    await plan(t.ctx, { key: 'k', due: Instant.parse('2026-11-14T12:00:00.000Z') });

    await ensureTick(t.ctx); // the 11:00 tick, which enqueues the 12:00 one when it runs
    await t.jobs.run({ name: TICK });
    clock.set(Instant.parse('2026-11-14T12:20:00.000Z'));
    await ensureTick(t.ctx); // a request at 12:20 asks for the 12:00 tick again
    await ensureTick(t.ctx);

    const key12 = `${TICK}:${t.organization.id}:2026-11-14T12`;
    expect(ticksIn(t).filter(key => key === key12)).toHaveLength(1);

    // Swept twice in the same hour (a Host retrying a tick), the work still runs once.
    expect(await runDue(t.ctx)).toEqual({ ran: 1, willRetry: 0, gaveUp: 0 });
    expect(await runDue(t.ctx)).toEqual({ ran: 0, willRetry: 0, gaveUp: 0 });
    expect(runs).toHaveLength(1);
  });

  it('sweeps each due row once after a gap of several days, tells the handlers they are late, and does not replay missed ticks', async () => {
    const clock = manualClock(TEST_NOW);
    const t = await createTestContext({ clock });
    registerSchedulerJobs({ clock });
    const runs = recordRuns();
    for (const day of [1, 2, 3]) {
      await plan(t.ctx, { key: `daily-${day}`, due: Instant.plus(TEST_NOW, Duration.hours(24 * day)) });
    }
    await ensureTick(t.ctx);

    // Downtime: nothing runs for five days; then the queue resumes with the one stale tick.
    clock.advance(Duration.hours(24 * 5));
    await t.jobs.run();

    expect(runs.map(run => run.key).sort()).toEqual(['daily-1', 'daily-2', 'daily-3']);
    expect(runs.map(run => run.lateBy?.toSeconds())).toEqual([4, 3, 2].map(days => days * 24 * 3600));
    expect(ticksIn(t)).toEqual([
      `${TICK}:${t.organization.id}:2026-11-14T12`,
      `${TICK}:${t.organization.id}:2026-11-19T13`, // the next hour from now, not the 119 missed ones
    ]);
  });

  it('drains the outbox', async () => {
    const t = await createTestContext();
    registerSchedulerJobs({ clock: t.clock });
    const filed = defineEventType('scheduler-test.request.filed.v1', z.object({ requestId: Id.schema }));
    const received: OutboxEvent[] = [];
    cleanups.push(subscribe(filed, { name: 'scheduler-test.react', handle: async (_ctx, event) => void received.push(event) }));
    const file = defineCommand('scheduler-test.file', async (ctx) => {
      await recordTestAuditEvent(ctx);
      return publish(ctx, filed, { subject: { kind: request, id: requestA }, data: { requestId: requestA } });
    });

    await file(t.ctx, {});
    // The outbox's own wake-up job is lost (no runner for it): the tick delivers the event.
    await ensureTick(t.ctx);
    await t.jobs.run({ name: TICK });
    expect(received).toHaveLength(1);
  });

  it('is restarted by the next request after the chain broke', async () => {
    const clock = manualClock(TEST_NOW);
    const t = await createTestContext({ clock });
    const hook = eventHandler(event => tickOnRequest(event, { clock }));

    await t.request(hook);
    expect(ticksIn(t)).toEqual([`${TICK}:${t.organization.id}:2026-11-14T12`]);

    // The chain breaks (the queue lost the job); three hours later the Organization makes a request.
    clock.advance(Duration.hours(3));
    await t.request(hook);
    await t.request(hook);
    expect(ticksIn(t)).toEqual([`${TICK}:${t.organization.id}:2026-11-14T12`, `${TICK}:${t.organization.id}:2026-11-14T15`]);
    const restarted = t.jobs.history.at(-1)!;
    expect(restarted.delaySeconds).toBe(Instant.durationBetween(clock.now(), tickFor(t.organization.id, clock.now()).runAt).toSeconds());
  });

  it('ignores a request with no Host context', async () => {
    await expect(tickOnRequest({ context: {} } as unknown as H3Event)).resolves.toBeUndefined();
  });
});

describe('finished work', () => {
  it('lists work given up after its last attempt, and is purged by the tick ninety days after it ran', async () => {
    const clock = manualClock(TEST_NOW);
    const t = await createTestContext({ clock });
    registerSchedulerJobs({ clock });
    recordRuns((work) => {
      if (work.key === 'broken') throw new Error('always broken');
    });
    await plan(t.ctx, { key: 'ran', due: TEST_NOW });
    await plan(t.ctx, { key: 'broken', due: TEST_NOW, requestId: requestB });
    for (let attempt = 1; attempt <= 10; attempt += 1) {
      await runDue(t.ctx);
      clock.advance(Duration.hours(1));
    }
    const failed = [{
      id: expect.any(String),
      kind: 'scheduler-test.remind',
      key: 'broken',
      subject: { kind: 'scheduler_test_request', id: requestB },
      dueAt: TEST_NOW,
      attempts: 10,
      lastError: 'Error: always broken',
      failedAt: Instant.plus(TEST_NOW, Duration.hours(9)),
    }];
    expect(await failedDueWork(t.ctx, {})).toEqual(failed);
    expect(await failedDueWork((await t.otherOrganization()).ctx, {})).toEqual([]);

    // A tick inside the ninety days keeps the row that ran: scheduling its key again leaves it done.
    await ensureTick(t.ctx);
    await t.jobs.run({ name: TICK });
    expect(await plan(t.ctx, { key: 'ran', due: clock.now() })).toMatchObject({ status: 'done' });

    clock.advance(Duration.hours(24 * 90));
    await ensureTick(t.ctx);
    await t.jobs.run({ name: TICK });
    expect(await plan(t.ctx, { key: 'ran', due: clock.now() })).toMatchObject({ status: 'scheduled' });
    expect(await failedDueWork(t.ctx, {})).toEqual(failed);
  });
});

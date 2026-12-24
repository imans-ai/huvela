/**
 * The transactional outbox, through its entry point on the in-memory database: what a rolled-back
 * publisher leaves behind, delivery to every subscriber, retries, redelivery, ordering per subject,
 * the wake-up job, and failures kept visible.
 */
import { afterEach, describe, expect, it } from 'vitest';
import { z } from 'zod';
import { register as registerOutboxComposition } from '../../../server/composition/outbox';
import { defineCommand, defineQuery } from '../../../server/kernel/http';
import { Id, defineSubjectKind, deterministicId, subjectKinds } from '../../../server/kernel/ids';
import {
  type EventType, type OutboxEvent, defineEventType, drainOutbox, failedDeliveries, publish, purgeDeliveredEvents, subscribe,
} from '../../../server/kernel/outbox';
import { Duration } from '../../../server/kernel/quantities';
import { Instant, manualClock } from '../../../server/kernel/time';
import { TEST_NOW, createTestContext, recordTestAuditEvent } from '../../support';

const note = subjectKinds.register(defineSubjectKind('outbox_test_note'), 'outbox-test');
const noteFiled = defineEventType('outbox-test.note.filed.v1', z.object({ noteId: Id.schema, step: z.number().int() }));
const noteArchived = defineEventType('outbox-test.note.archived.v1', z.object({ noteId: Id.schema }));

const noteA = deterministicId('outbox-test', 'note-a');
const noteB = deterministicId('outbox-test', 'note-b');

/** A publisher: files a note and publishes the event in the same command. */
const fileNote = defineCommand('outbox-test.fileNote', async (ctx, input: { noteId: Id; step?: number; fail?: boolean }) => {
  const event = await publish(ctx, noteFiled, { subject: { kind: note, id: input.noteId }, data: { noteId: input.noteId, step: input.step ?? 1 } });
  await recordTestAuditEvent(ctx, 'outbox-test.note.filed');
  if (input.fail) throw new Error('the publisher failed after publishing');
  return event;
});

const unsubscribers: (() => void)[] = [];
function on<D extends Record<string, unknown>>(eventType: EventType<D>, name: string, handle: (event: OutboxEvent<D>) => void | Promise<void>) {
  unsubscribers.push(subscribe(eventType, { name, handle: async (_ctx, event) => handle(event) }));
}
afterEach(() => unsubscribers.splice(0).forEach(unsubscribe => unsubscribe()));

describe('publishing', () => {
  it('delivers a committed event to every subscriber, in the envelope', async () => {
    const t = await createTestContext();
    const audit: OutboxEvent[] = [];
    const inbox: OutboxEvent[] = [];
    on(noteFiled, 'audit-test.recordFiling', event => void audit.push(event));
    on(noteFiled, 'inbox-test.notify', event => void inbox.push(event));

    const published = await fileNote(t.ctx, { noteId: noteA });
    expect(await drainOutbox(t.ctx)).toEqual({ delivered: 2, willRetry: 0, gaveUp: 0 });

    const envelope = {
      id: published.id,
      type: 'outbox-test.note.filed.v1',
      organizationId: t.organization.id,
      legalEntityId: null,
      occurredAt: TEST_NOW,
      subject: { kind: 'outbox_test_note', id: noteA },
      data: { noteId: noteA, step: 1 },
    };
    expect(published).toEqual(envelope);
    expect(audit).toEqual([envelope]);
    expect(inbox).toEqual([envelope]);
    expect(await drainOutbox(t.ctx)).toEqual({ delivered: 0, willRetry: 0, gaveUp: 0 });
  });

  it('never delivers an event whose transaction rolled back', async () => {
    const t = await createTestContext();
    const received: OutboxEvent[] = [];
    on(noteFiled, 'audit-test.recordFiling', event => void received.push(event));

    await expect(fileNote(t.ctx, { noteId: noteA, fail: true })).rejects.toThrow(/publisher failed/);
    expect(await drainOutbox(t.ctx)).toEqual({ delivered: 0, willRetry: 0, gaveUp: 0 });
    expect(received).toEqual([]);
    expect(t.jobs.pending).toEqual([]);
  });

  it('refuses to publish outside a command', async () => {
    const t = await createTestContext();
    const read = defineQuery('outbox-test.read', async ctx => publish(ctx as never, noteFiled, { subject: { kind: note, id: noteA }, data: { noteId: noteA, step: 1 } }));
    await expect(read(t.ctx, {})).rejects.toThrow(/inside a command/);
    await expect(publish(t.ctx as never, noteFiled, { subject: { kind: note, id: noteA }, data: { noteId: noteA, step: 1 } })).rejects.toThrow(/inside a command/);
  });

  it('refuses data that does not match the event type, and an unregistered subject kind', async () => {
    const t = await createTestContext();
    const publishRaw = defineCommand('outbox-test.publishRaw', async (ctx, input: { kind: string; data: unknown }) =>
      publish(ctx, noteFiled, { subject: { kind: input.kind as never, id: noteA }, data: input.data as never }));
    await expect(publishRaw(t.ctx, { kind: 'outbox_test_note', data: { noteId: noteA, step: 'one' } })).rejects.toMatchObject({ code: 'invalid_input' });
    await expect(publishRaw(t.ctx, { kind: 'nobody_registered_this', data: { noteId: noteA, step: 1 } })).rejects.toMatchObject({ code: 'invalid_input' });
  });

  it('keeps events of one Organization away from another\'s drain', async () => {
    const t = await createTestContext();
    const other = await t.otherOrganization();
    const received: string[] = [];
    on(noteFiled, 'audit-test.recordFiling', event => void received.push(event.organizationId));

    await fileNote(t.ctx, { noteId: noteA });
    expect(await drainOutbox(other.ctx)).toEqual({ delivered: 0, willRetry: 0, gaveUp: 0 });
    expect(await drainOutbox(t.ctx)).toEqual({ delivered: 1, willRetry: 0, gaveUp: 0 });
    expect(received).toEqual([t.organization.id]);
  });
});

describe('event type names', () => {
  it('are refused without a version when they are declared', () => {
    expect(() => defineEventType('outbox-test.note.filed', z.object({}))).toThrow(/versioned/);
    expect(() => subscribe({ type: 'outbox-test.note.filed', data: z.object({}) }, { name: 'a.b', handle: async () => {} })).toThrow(/defineEventType/);
  });
});

describe('failing subscribers', () => {
  it('are retried later and do not stop the others', async () => {
    const clock = manualClock(TEST_NOW);
    const t = await createTestContext({ clock });
    const healthy: Id[] = [];
    let failuresLeft = 2;
    on(noteFiled, 'flaky-test.react', () => {
      if (failuresLeft-- > 0) throw new Error('downstream is unavailable');
    });
    on(noteFiled, 'healthy-test.react', event => void healthy.push(event.id));

    const event = await fileNote(t.ctx, { noteId: noteA });
    expect(await drainOutbox(t.ctx)).toEqual({ delivered: 1, willRetry: 1, gaveUp: 0 });
    expect(healthy).toEqual([event.id]);

    // Not due yet: the first retry waits thirty seconds.
    expect(await drainOutbox(t.ctx)).toEqual({ delivered: 0, willRetry: 0, gaveUp: 0 });
    clock.advance(Duration.seconds(30));
    expect(await drainOutbox(t.ctx)).toEqual({ delivered: 0, willRetry: 1, gaveUp: 0 });
    clock.advance(Duration.seconds(60));
    expect(await drainOutbox(t.ctx)).toEqual({ delivered: 1, willRetry: 0, gaveUp: 0 });
    expect(healthy).toEqual([event.id]);
  });

  it('roll back what the failed attempt wrote', async () => {
    const clock = manualClock(TEST_NOW);
    const t = await createTestContext({ clock });
    let fail = true;
    unsubscribers.push(subscribe(noteFiled, {
      name: 'writer-test.react',
      handle: async (ctx, event) => {
        await publish(ctx, noteArchived, { subject: event.subject, data: { noteId: event.data.noteId } });
        if (fail) throw new Error('failed after writing');
      },
    }));
    const archived: Id[] = [];
    on(noteArchived, 'archive-test.react', e => void archived.push(e.data.noteId));

    await fileNote(t.ctx, { noteId: noteA });
    await drainOutbox(t.ctx);
    expect(archived).toEqual([]); // the event published by the failed attempt was rolled back with it

    fail = false;
    clock.advance(Duration.seconds(30));
    expect(await drainOutbox(t.ctx)).toEqual({ delivered: 2, willRetry: 0, gaveUp: 0 });
    expect(archived).toEqual([noteA]);
  });

  it('are given up after the last attempt and kept visible', async () => {
    const clock = manualClock(TEST_NOW);
    const t = await createTestContext({ clock });
    on(noteFiled, 'broken-test.react', () => {
      throw new Error('always broken');
    });
    const event = await fileNote(t.ctx, { noteId: noteA });

    const outcomes: string[] = [];
    for (let attempt = 1; attempt <= 10; attempt += 1) {
      const report = await drainOutbox(t.ctx);
      outcomes.push(report.gaveUp ? 'gave up' : report.willRetry ? 'retry' : 'nothing');
      clock.advance(Duration.of({ hours: 1 }));
    }
    expect(outcomes).toEqual([...Array<string>(9).fill('retry'), 'gave up']);
    expect(await drainOutbox(t.ctx)).toEqual({ delivered: 0, willRetry: 0, gaveUp: 0 });

    const failures = await failedDeliveries(t.ctx, {});
    expect(failures).toEqual([{
      deliveryId: expect.any(String),
      eventId: event.id,
      type: 'outbox-test.note.filed.v1',
      subject: { kind: 'outbox_test_note', id: noteA },
      occurredAt: TEST_NOW,
      subscriber: 'broken-test.react',
      attempts: 10,
      lastError: 'Error: always broken',
      failedAt: Instant.plus(TEST_NOW, Duration.of({ hours: 9 })),
    }]);
    const other = await t.otherOrganization();
    expect(await failedDeliveries(other.ctx, {})).toEqual([]);
  });
});

describe('redelivery', () => {
  it('after a crash between handling and marking is safe for an idempotent handler', async () => {
    const clock = manualClock(TEST_NOW);
    const t = await createTestContext({ clock });
    // An effect outside the database (a mail, a file), made idempotent by the event id.
    const sent = new Map<Id, number>();
    let crash = true;
    on(noteFiled, 'mailer-test.send', (event) => {
      sent.set(event.id, (sent.get(event.id) ?? 0) + 1);
      // The effect happened; the process dies before the delivery is marked.
      if (crash) throw new Error('process killed before the acknowledgement');
    });
    const handledIds = new Set<Id>();
    on(noteFiled, 'idempotent-test.send', (event) => {
      if (handledIds.has(event.id)) return;
      handledIds.add(event.id);
    });

    const event = await fileNote(t.ctx, { noteId: noteA });
    await drainOutbox(t.ctx);
    crash = false;
    clock.advance(Duration.seconds(30));
    expect(await drainOutbox(t.ctx)).toEqual({ delivered: 1, willRetry: 0, gaveUp: 0 });

    expect(sent.get(event.id)).toBe(2); // delivered at least once: the same event, twice
    expect([...handledIds]).toEqual([event.id]);
  });
});

describe('ordering', () => {
  it('delivers the events of one subject in publication order, even across retries', async () => {
    const clock = manualClock(TEST_NOW);
    const t = await createTestContext({ clock });
    const seen: string[] = [];
    let failFirst = true;
    on(noteFiled, 'sequence-test.react', (event) => {
      if (event.data.noteId === noteA && event.data.step === 1 && failFirst) {
        failFirst = false;
        throw new Error('first step fails once');
      }
      seen.push(`${event.data.noteId === noteA ? 'A' : 'B'}${event.data.step}`);
    });

    for (const step of [1, 2, 3]) await fileNote(t.ctx, { noteId: noteA, step });
    await fileNote(t.ctx, { noteId: noteB, step: 1 });

    // A1 fails: A2 and A3 wait behind it; B is another subject and is not held up.
    expect(await drainOutbox(t.ctx)).toEqual({ delivered: 1, willRetry: 1, gaveUp: 0 });
    expect(seen).toEqual(['B1']);
    clock.advance(Duration.seconds(30));
    expect(await drainOutbox(t.ctx)).toEqual({ delivered: 3, willRetry: 0, gaveUp: 0 });
    expect(seen).toEqual(['B1', 'A1', 'A2', 'A3']);
  });
});

describe('the wake-up job', () => {
  it('is enqueued after commit, and delivers when it runs', async () => {
    registerOutboxComposition();
    const t = await createTestContext();
    const received: Id[] = [];
    on(noteFiled, 'audit-test.recordFiling', event => void received.push(event.id));

    const twice = defineCommand('outbox-test.fileTwice', async (ctx) => {
      await fileNote(ctx, { noteId: noteA, step: 1 });
      await fileNote(ctx, { noteId: noteA, step: 2 });
    });
    await twice(t.ctx, {});
    expect(t.jobs.pending.map(job => job.name)).toEqual(['huvela.outbox.drain']); // one per transaction

    await t.jobs.run();
    expect(received).toHaveLength(2);
  });

  it('is not needed: with no job runner, a later drain still delivers', async () => {
    const t = await createTestContext();
    const received: Id[] = [];
    on(noteFiled, 'audit-test.recordFiling', event => void received.push(event.id));

    await fileNote(t.ctx, { noteId: noteA });
    expect(t.jobs.pending).toHaveLength(1); // enqueued, but nothing runs it
    expect(received).toEqual([]);
    await drainOutbox(t.ctx);
    expect(received).toHaveLength(1);
  });

  it('is enqueued again for the next retry', async () => {
    const t = await createTestContext();
    on(noteFiled, 'flaky-test.react', () => {
      throw new Error('downstream is unavailable');
    });
    await fileNote(t.ctx, { noteId: noteA });
    await drainOutbox(t.ctx);
    expect(t.jobs.pending.map(({ name, delaySeconds }) => ({ name, delaySeconds }))).toEqual([
      { name: 'huvela.outbox.drain', delaySeconds: undefined },
      { name: 'huvela.outbox.drain', delaySeconds: 30 },
    ]);
  });

  it('is not enqueued for an event nobody subscribes to', async () => {
    const t = await createTestContext();
    await fileNote(t.ctx, { noteId: noteA });
    expect(t.jobs.pending).toEqual([]);
  });
});

describe('draining', () => {
  it('refuses to run inside an operation', async () => {
    const t = await createTestContext();
    const inside = defineCommand('outbox-test.drainInside', async ctx => drainOutbox(ctx));
    await expect(inside(t.ctx, {})).rejects.toThrow(/outside any operation/);
  });
});

describe('purging delivered events', () => {
  const days = (n: number) => Duration.hours(24 * n);

  it('deletes events delivered to every subscriber more than thirty days ago, and keeps the rest', async () => {
    const clock = manualClock(TEST_NOW);
    const t = await createTestContext({ clock });
    let fail = true;
    on(noteFiled, 'audit-test.recordFiling', () => {});
    on(noteArchived, 'flaky-test.react', () => {
      if (fail) throw new Error('downstream is unavailable');
    });
    const archive = defineCommand('outbox-test.archiveNote', async (ctx, input: { noteId: Id }) => {
      await recordTestAuditEvent(ctx, 'outbox-test.note.archived');
      return publish(ctx, noteArchived, { subject: { kind: note, id: input.noteId }, data: { noteId: input.noteId } });
    });

    await fileNote(t.ctx, { noteId: noteA });
    await archive(t.ctx, { noteId: noteB });
    expect(await drainOutbox(t.ctx)).toEqual({ delivered: 1, willRetry: 1, gaveUp: 0 });

    clock.advance(days(30));
    expect(await purgeDeliveredEvents(t.ctx, {})).toBe(0); // delivered exactly thirty days ago: kept
    clock.advance(Duration.hours(1));
    expect(await purgeDeliveredEvents(t.ctx, {})).toBe(1);
    expect(await purgeDeliveredEvents(t.ctx, {})).toBe(0);

    // The archived note's delivery is still pending; once delivered, it waits thirty days of its own.
    fail = false;
    expect(await drainOutbox(t.ctx)).toEqual({ delivered: 1, willRetry: 0, gaveUp: 0 });
    expect(await purgeDeliveredEvents(t.ctx, {})).toBe(0);
    clock.advance(days(31));
    const other = await t.otherOrganization();
    expect(await purgeDeliveredEvents(other.ctx, {})).toBe(0);
    expect(await purgeDeliveredEvents(t.ctx, {})).toBe(1);
  });

  it('keeps a delivery the outbox gave up on, and drops an event nobody subscribed to after thirty days', async () => {
    const clock = manualClock(TEST_NOW);
    const t = await createTestContext({ clock });
    await fileNote(t.ctx, { noteId: noteA });
    on(noteFiled, 'broken-test.react', () => {
      throw new Error('always broken');
    });
    await fileNote(t.ctx, { noteId: noteB });
    for (let attempt = 1; attempt <= 10; attempt += 1) {
      await drainOutbox(t.ctx);
      clock.advance(Duration.hours(1));
    }
    expect(await failedDeliveries(t.ctx, {})).toHaveLength(1);

    clock.advance(days(60));
    expect(await purgeDeliveredEvents(t.ctx, {})).toBe(1);
    expect(await failedDeliveries(t.ctx, {})).toHaveLength(1);
  });
});

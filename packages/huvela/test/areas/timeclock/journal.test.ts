/**
 * The `journal` group of the `timeclock` area through its entry point: a punch recorded with its
 * receipt and its entry in both chains, a gapless sequence under concurrent punches, idempotent
 * retries, annotations that never block, identification refusals and nothing else, the stable
 * `punches` read, the worker's own reads, the Period Lock of a Time Sheet and the Processing
 * Registry declaration. The migration is checked by the drift test of `test/db`.
 */
import { and, asc, eq, sql } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';
import {
  type PunchAlert, journalEntryKind, myPunches, myTime, punchRecorded, punches, receipt, receiptsSince, recordPunch, registerPunchAlertSource, registerPunchZoneSource,
  punchStream, seedDemoPunches, verifyJournal,
} from '../../../server/areas/timeclock';
import { timeclockJournal } from '../../../server/areas/timeclock/journal/schema';
import { timeclockRecorder } from '../../../server/areas/timeclock/recorders/schema';
import { evidenceChainEntry } from '../../../server/kernel/audit/schema';
import { verifyEvidenceChain } from '../../../server/kernel/audit';
import { Duration } from '../../../server/kernel/quantities';
import { outboxEvent } from '../../../server/kernel/outbox/schema';
import { privacyDeclarations } from '../../../server/composition';
import { defineQuery } from '../../../server/kernel/http';
import { type Id, deterministicId } from '../../../server/kernel/ids';
import { definePeriodOwner } from '../../../server/kernel/periods';
import { Instant, LocalDate, TimeZone, manualClock } from '../../../server/kernel/time';
import { TEST_NOW, auditEventsOf, expectAuditEvent, expectImmutable } from '../../support';
import { administrator, brazilianEntity, hire, portugueseEntity, worker } from './world';

const sheets = definePeriodOwner({ owner: 'test-timeclock-sheets', reopenPermission: 'huvela.test_timeclock_sheets.reopen' });

const key = (n: number | string) => `punch-key-${String(n).padStart(6, '0')}`;
const punch = (w: { ctx: Parameters<typeof recordPunch>[0] }, idempotencyKey: string, extra: object = {}) =>
  recordPunch(w.ctx, { collector: 'web', idempotencyKey, ...extra });

/** An Organization with a Brazilian company, one hired worker and their session. */
async function office(options: Parameters<typeof administrator>[0] = {}) {
  const t = await administrator(options);
  const entity = await brazilianEntity(t);
  const hired = await hire(t, { legalEntityId: entity });
  const w = await worker(t, hired);
  return { t, entity, hired, w };
}

type Test = Awaited<ReturnType<typeof administrator>>;

/** The journal rows and Recorders of the test's Organization (the file's database is shared). */
const journalOf = (t: Test) => t.db.select().from(timeclockJournal).where(eq(timeclockJournal.organizationId, t.organization.id)).orderBy(asc(timeclockJournal.sequence));
const recordersOf = (t: Test) => t.db.select().from(timeclockRecorder).where(eq(timeclockRecorder.organizationId, t.organization.id));

describe('recording a punch', () => {
  it('records the mark with its receipt, in the legal zone, in a Recorder that says it is managerial', async () => {
    const { t, hired, w } = await office();
    const result = await expectAuditEvent(t, { action: 'timeclock.punch.recorded', subject: { kind: 'timeclock_journal_entry', personId: hired.personId } }, () => punch(w, key(1)));
    expect(result.replayed).toBe(false);
    expect(result.serverNow).toBe(TEST_NOW);
    const mark = result.receipt;
    expect(mark).toMatchObject({
      sequence: 1,
      punchedAt: TEST_NOW,
      recordedAt: TEST_NOW,
      localDate: '2026-11-14',
      localTime: '09:00:00',
      timeZone: 'America/Sao_Paulo',
      offsetSeconds: -10800,
      collector: 'web',
      transport: 'direct',
      online: true,
      annotations: [],
      hasEvidence: false,
      draft: true,
      relationshipId: hired.relationshipId,
      recorder: { kind: 'builtin', classification: { code: 'managerial', formal: false, receiptNoticeKey: 'huvela.pack.br.timeclock.receipt_notices.managerial' } },
      employer: { name: 'Alfa Ponto 1 Ltda.' },
    });
    expect(mark.worker.displayName).toContain('Marta Prado');
    expect(mark.hash).toMatch(/^[0-9a-f]{64}$/);
    expect(mark.prevHash).toBe('0'.repeat(64));
  });

  it('puts every mark in the Recorder\'s own chain and in the Organization\'s evidence chain, and both verify', async () => {
    const clock = manualClock(TEST_NOW);
    const { t, w } = await office({ clock });
    const first = (await punch(w, key(1))).receipt;
    clock.advance(Duration.seconds(1));
    const second = (await punch(w, key(2))).receipt;
    const third = (await punch(w, key(3))).receipt;
    expect([first.sequence, second.sequence, third.sequence]).toEqual([1, 2, 3]);
    expect(second.prevHash).toBe(first.hash);
    expect(third.prevHash).toBe(second.hash);

    const recorderId = first.recorder.id;
    expect(await verifyJournal(t.ctx, { recorderId })).toMatchObject({ valid: true, checked: 3, head: { sequence: 3, hash: third.hash } });
    expect(await verifyJournal(t.ctx, { recorderId, fromSequence: 2 })).toMatchObject({ valid: true, checked: 2 });
    const [recorder] = await t.db.select().from(timeclockRecorder).where(eq(timeclockRecorder.id, recorderId));
    expect(recorder).toMatchObject({ lastSequence: 3, highWaterMark: 3, lastHash: third.hash });

    const evidence = await t.db.select().from(evidenceChainEntry)
      .where(and(eq(evidenceChainEntry.organizationId, t.organization.id), eq(evidenceChainEntry.source, 'timeclock.journal')))
      .orderBy(asc(evidenceChainEntry.sequence));
    expect(evidence.map(entry => entry.contentHash)).toEqual([first.hash, second.hash, third.hash]);
    expect(evidence.map(entry => entry.sourceId)).toEqual([first.journalId, second.journalId, third.journalId]);
    expect(await verifyEvidenceChain(t.ctx)).toMatchObject({ valid: true });
  });

  it('notices a journal row that was changed behind the module\'s back', async () => {
    const { t, w } = await office();
    const mark = (await punch(w, key(1))).receipt;
    await punch(w, key(2));
    // Only a database administrator could do this: the triggers are switched off for the one statement.
    await t.db.execute(sql.raw('alter table "huvela"."timeclock_journal" disable trigger user'));
    try {
      await t.db.update(timeclockJournal).set({ workerValue: '999999' }).where(eq(timeclockJournal.id, mark.journalId));
    }
    finally {
      await t.db.execute(sql.raw('alter table "huvela"."timeclock_journal" enable trigger user'));
    }
    expect(await verifyJournal(t.ctx, { recorderId: mark.recorder.id })).toEqual({ valid: false, sequence: 1, problem: 'altered', recorderId: mark.recorder.id });
  });

  it('keeps the sequence gapless and the chain intact under concurrent punches, of one worker and of several', async () => {
    const t = await administrator();
    const entity = await brazilianEntity(t);
    const workers = [];
    for (let index = 0; index < 3; index += 1) workers.push(await worker(t, await hire(t, { legalEntityId: entity })));
    const taps = workers.flatMap((w, index) => [1, 2, 3].map(tap => punch(w, key(`${index}-${tap}`))));
    const results = await Promise.all(taps);
    const sequences = results.map(result => result.receipt.sequence).sort((a, b) => a - b);
    expect(sequences).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9]);
    expect(new Set(results.map(result => result.receipt.recorder.id)).size).toBe(1);
    const recorderId = results[0]!.receipt.recorder.id;
    expect(await verifyJournal(t.ctx, { recorderId })).toMatchObject({ valid: true, checked: 9 });
    const recorders = await recordersOf(t);
    expect(recorders).toHaveLength(1);
    expect(recorders[0]).toMatchObject({ lastSequence: 9, highWaterMark: 9 });
    expect(await verifyEvidenceChain(t.ctx)).toMatchObject({ valid: true });
  });

  it('refuses to change or delete a record: the journal is immutable', async () => {
    const { t, w } = await office();
    const mark = (await punch(w, key(1))).receipt;
    await expectImmutable(t, timeclockJournal);
    await expect(t.db.update(timeclockJournal).set({ workerValue: 'x' }).where(eq(timeclockJournal.id, mark.journalId))).rejects.toThrow();
    await expect(t.db.delete(timeclockJournal).where(eq(timeclockJournal.id, mark.journalId))).rejects.toThrow();
  });

  it('publishes the event of a recorded punch with references only', async () => {
    const { t, hired, w } = await office();
    const mark = (await punch(w, key(1))).receipt;
    const events = await t.db.select().from(outboxEvent).where(and(eq(outboxEvent.organizationId, t.organization.id), eq(outboxEvent.type, 'timeclock.punch.recorded.v1')));
    expect(events).toHaveLength(1);
    expect(events[0]!.data).toEqual({ journalId: mark.journalId, recorderId: mark.recorder.id, relationshipId: hired.relationshipId, localDate: '2026-11-14' });
    expect(journalEntryKind).toBe('timeclock_journal_entry');
    expect(punchRecorded.type).toBe('timeclock.punch.recorded.v1');
  });
});

describe('the Period Lock of a Time Sheet', () => {
  it('watches the stream of punches: a punch into a locked month gives its lock one Period Impact, and a lock on another worker none', async () => {
    const { t, entity, hired, w } = await office();
    const other = await hire(t, { legalEntityId: entity });
    const lockOf = (name: string, relationshipId: string) => sheets.lock(t.ctx, {
      kind: 'time_sheet',
      from: LocalDate.parse('2026-11-01'),
      to: LocalDate.parse('2026-12-01'),
      artifact: { kind: 'test_sheet', id: deterministicId('timeclock-test', name) },
      uses: [],
      watches: [{ stream: punchStream.name, subjectId: relationshipId as never }],
    });
    const mine = await lockOf('mine', hired.relationshipId);
    const theirs = await lockOf('theirs', other.relationshipId);
    const mark = (await punch(w, key(1))).receipt;
    const impacts = await sheets.impacts(t.ctx, { lockId: mine.id });
    expect(impacts).toEqual([expect.objectContaining({ stream: 'timeclock.punch', cause: { kind: 'punch', id: mark.journalId } })]);
    expect(await sheets.impacts(t.ctx, { lockId: theirs.id })).toEqual([]);
  });
});

describe('a retried idempotency key', () => {
  it('returns the first punch, records nothing new, and is audited', async () => {
    const { t, w } = await office();
    const first = await punch(w, key(1));
    const again = await expectAuditEvent(t, { action: 'timeclock.punch.retried', subject: { kind: 'timeclock_journal_entry', id: first.receipt.journalId } }, () => punch(w, key(1)));
    expect(again.replayed).toBe(true);
    expect(again.receipt).toEqual(first.receipt);
    expect(await journalOf(t)).toHaveLength(1);
    expect((await auditEventsOf(t)).filter(event => event.action === 'timeclock.punch.recorded')).toHaveLength(1);
  });

  it('is per person: another worker may use the same key', async () => {
    const { t, entity, w } = await office();
    const other = await worker(t, await hire(t, { legalEntityId: entity }));
    const mine = await punch(w, key(1));
    const theirs = await punch(other, key(1));
    expect(theirs.replayed).toBe(false);
    expect(theirs.receipt.journalId).not.toBe(mine.receipt.journalId);
  });

  it('is required, of 8 to 100 characters', async () => {
    const { w } = await office();
    await expect(punch(w, 'short')).rejects.toMatchObject({ code: 'invalid_input', details: { rule: 'idempotency_key_required' } });
    await expect(punch(w, 'k'.repeat(101))).rejects.toMatchObject({ code: 'invalid_input' });
  });
});

describe('annotations never block a punch', () => {
  it('marks a second tap within the window and keeps both punches', async () => {
    const clock = manualClock(TEST_NOW);
    const { t, w } = await office({ clock });
    const first = await punch(w, key(1));
    clock.advance(Duration.seconds(40));
    const second = await punch(w, key(2));
    clock.advance(Duration.seconds(600));
    const third = await punch(w, key(3));
    expect(first.receipt.annotations).toEqual([]);
    expect(second.receipt.annotations).toEqual(['probable_duplicate']);
    expect(third.receipt.annotations).toEqual([]);
    expect(await journalOf(t)).toHaveLength(3);
  });

  it('records a device clock far from the server\'s, and a device zone that differs, with the claimed time as the server saw it', async () => {
    const { w } = await office();
    const result = await punch(w, key(1), { deviceClock: Instant.plus(TEST_NOW, Duration.hours(2)), deviceZone: TimeZone.parse('America/Manaus') });
    expect(result.receipt.annotations).toEqual(['clock_skew', 'device_zone_differs']);
    expect(result.receipt.punchedAt).toBe(TEST_NOW);
  });

  it('records a punch outside the relationship\'s dates, in the Legal Entity\'s zone, with the annotation', async () => {
    const { t, hired, w } = await office();
    const upcoming = await hire(t, { legalEntityId: await brazilianEntity(t, 2), personId: hired.personId, start: '2027-03-01' });
    const result = await punch(w, key(1), { relationshipId: upcoming.relationshipId });
    expect(result.receipt).toMatchObject({ relationshipId: upcoming.relationshipId, annotations: ['status_not_active'], timeZone: 'America/Sao_Paulo', localDate: '2026-11-14' });
  });

  it('records a punch on a Saturday, whatever any schedule says (the clock is a Saturday)', async () => {
    const { w } = await office();
    const result = await punch(w, key(1));
    expect(Instant.inZone(result.receipt.punchedAt, TimeZone.parse('America/Sao_Paulo')).date).toBe('2026-11-14');
    expect(result.receipt.annotations).toEqual([]);
  });

  it('takes the legal zone from a registered override and asks registered sources for alerts, and a failing source never fails the punch', async () => {
    const { w } = await office();
    const alert: PunchAlert = { code: 'band_crossed', messageKey: 'huvela.worktime.alerts.band_crossed', params: { limitAt: '2026-11-14T13:00:00.000Z' } };
    const unregister = [
      registerPunchZoneSource(async () => TimeZone.parse('America/Manaus')),
      registerPunchAlertSource(async () => [alert]),
      registerPunchAlertSource(async () => {
        throw new Error('a source that breaks');
      }),
    ];
    try {
      const result = await punch(w, key(1));
      expect(result.receipt).toMatchObject({ timeZone: 'America/Manaus', localTime: '08:00:00', offsetSeconds: -14400 });
      expect(result.alerts).toEqual([alert]);
    }
    finally {
      for (const stop of unregister) stop();
    }
  });
});

describe('identification refusals, and only those', () => {
  it('refuses a session linked to no Person', async () => {
    const { t } = await office();
    const stranger = await t.asUser({ id: 'stranger' }, { permissions: ['huvela.self.use', 'huvela.timeclock.punch'] });
    await expect(punch(stranger, key(1))).rejects.toMatchObject({ code: 'domain_rule_violated', details: { rule: 'not_linked' } });
  });

  it('refuses another person\'s relationship, and one that does not exist', async () => {
    const { t, entity, w } = await office();
    const other = await hire(t, { legalEntityId: entity });
    await expect(punch(w, key(1), { relationshipId: other.relationshipId })).rejects.toMatchObject({ code: 'no_access', details: { rule: 'not_your_relationship' } });
    await expect(punch(w, key(2), { relationshipId: '01a1dd71-3430-77e4-8c12-3aabaff17c64' })).rejects.toMatchObject({ code: 'no_access' });
    expect(await journalOf(t)).toHaveLength(0);
  });

  it('refuses a cancelled relationship and a draft', async () => {
    const { t, hired, w } = await office();
    const cancelled = await hire(t, { legalEntityId: await brazilianEntity(t, 2), personId: hired.personId, start: '2027-01-04', cancel: true });
    const draft = await hire(t, { legalEntityId: await brazilianEntity(t, 3), personId: hired.personId, start: '2027-02-01', confirm: false });
    await expect(punch(w, key(1), { relationshipId: cancelled.relationshipId })).rejects.toMatchObject({ details: { rule: 'relationship_cancelled' } });
    await expect(punch(w, key(2), { relationshipId: draft.relationshipId })).rejects.toMatchObject({ details: { rule: 'relationship_not_confirmed' } });
  });

  it('refuses a relationship that does not track time, and asks which relationship when two do', async () => {
    const t = await administrator();
    const entity = await brazilianEntity(t);
    const officer = await hire(t, { legalEntityId: entity, kind: 'officer' });
    const officerWorker = await worker(t, officer);
    await expect(punch(officerWorker, key(1))).rejects.toMatchObject({ code: 'domain_rule_violated', details: { rule: 'not_tracked' } });

    const twice = await hire(t, { legalEntityId: entity });
    await hire(t, { legalEntityId: await brazilianEntity(t, 2), personId: twice.personId });
    const both = await worker(t, twice, 'worker-two-jobs');
    await expect(punch(both, key(2))).rejects.toMatchObject({ code: 'invalid_input', details: { rule: 'choose_relationship' } });
    const chosen = await punch(both, key(3), { relationshipId: twice.relationshipId });
    expect(chosen.receipt.relationshipId).toBe(twice.relationshipId);
  });

  it('refuses a worker none of whose relationships has started: the Actor Stage keeps a pre-hire from punching', async () => {
    const t = await administrator();
    const entity = await brazilianEntity(t);
    const early = await hire(t, { legalEntityId: entity, start: '2027-06-01' });
    const upcoming = await worker(t, early);
    await expect(punch(upcoming, key(1))).rejects.toMatchObject({ code: 'no_access' });
  });
});

describe('the worker\'s own reads', () => {
  it('shows the punch page: server clock, relationships that track time, today\'s marks and the last 48 hours', async () => {
    const clock = manualClock(Instant.parse('2026-11-12T11:00:00.000Z'));
    const { t, hired, w } = await office({ clock });
    expect(await myTime(w.ctx, {})).toMatchObject({ linked: true, canPunch: true, selectedId: hired.relationshipId, today: [], recent: [] });
    const before = await punch(w, key(1));
    clock.advance(Duration.hours(5));
    const after = await punch(w, key(2));
    clock.set(Instant.parse('2026-11-13T15:00:00.000Z'));
    const page = await myTime(w.ctx, {});
    expect(page.serverNow).toBe(clock.now());
    expect(page.relationships).toEqual([expect.objectContaining({
      id: hired.relationshipId, timeZone: 'America/Sao_Paulo', localDate: '2026-11-13', methods: ['web', 'mobile', 'import'], asksLocation: false, locationNotice: null,
      recorderClassification: expect.objectContaining({ formal: false }),
    })]);
    expect(page.today).toEqual([]);
    expect(page.recent.map(item => item.journalId)).toEqual([after.receipt.journalId, before.receipt.journalId]);
    clock.set(Instant.parse('2026-11-15T12:00:00.000Z'));
    expect((await myTime(w.ctx, {})).recent).toEqual([]);
    expect(t).toBeDefined();
  });

  it('lists my marks a page at a time, gives one receipt and the receipts since an instant, and shows nobody else\'s', async () => {
    const clock = manualClock(Instant.parse('2026-11-10T11:00:00.000Z'));
    const { t, entity, hired, w } = await office({ clock });
    const marks = [];
    for (let index = 1; index <= 5; index += 1) {
      marks.push((await punch(w, key(index))).receipt);
      clock.advance(Duration.hours(3));
    }
    const other = await worker(t, await hire(t, { legalEntityId: entity }));
    const theirs = (await punch(other, key(9))).receipt;

    const first = await myPunches(w.ctx, { limit: 2 });
    expect(first.items.map(item => item.journalId)).toEqual([marks[4]!.journalId, marks[3]!.journalId]);
    expect(first.nextBefore).toBe(marks[3]!.punchedAt);
    const second = await myPunches(w.ctx, { limit: 2, before: first.nextBefore! });
    expect(second.items.map(item => item.journalId)).toEqual([marks[2]!.journalId, marks[1]!.journalId]);
    const last = await myPunches(w.ctx, { limit: 2, before: second.nextBefore! });
    expect(last.items.map(item => item.journalId)).toEqual([marks[0]!.journalId]);
    expect(last.nextBefore).toBeNull();

    expect(await receipt(w.ctx, { journalId: marks[2]!.journalId })).toEqual(marks[2]);
    await expect(receipt(w.ctx, { journalId: theirs.journalId })).rejects.toMatchObject({ code: 'not_found' });
    const since = await receiptsSince(w.ctx, { relationshipId: hired.relationshipId, since: marks[3]!.punchedAt });
    expect(since.map(item => item.journalId)).toEqual([marks[4]!.journalId, marks[3]!.journalId]);
  });
});

describe('punches, the read worktime binds to', () => {
  it('returns the marks of relationships by local date, oldest first, with the Recorder\'s classification', async () => {
    const clock = manualClock(Instant.parse('2026-11-09T11:00:00.000Z'));
    const { t, entity, hired, w } = await office({ clock });
    const other = await hire(t, { legalEntityId: entity });
    const otherWorker = await worker(t, other);
    const a = (await punch(w, key(1))).receipt;
    clock.advance(Duration.hours(24));
    const b = (await punch(w, key(2))).receipt;
    const c = (await punch(otherWorker, key(3))).receipt;
    clock.advance(Duration.hours(24));
    await punch(w, key(4));

    const marks = await punches(t.ctx, { relationshipIds: [hired.relationshipId, other.relationshipId], from: LocalDate.parse('2026-11-09'), to: LocalDate.parse('2026-11-10') });
    expect(new Set(marks.map(mark => mark.journalId))).toEqual(new Set([a.journalId, b.journalId, c.journalId]));
    expect(marks.filter(mark => mark.relationshipId === hired.relationshipId).map(mark => mark.journalId)).toEqual([a.journalId, b.journalId]);
    expect(marks.find(mark => mark.journalId === a.journalId)).toMatchObject({ localDate: '2026-11-09', localTime: '08:00:00', timeZone: 'America/Sao_Paulo', collector: 'web', online: true });
    expect(marks.every(mark => mark.classification === 'managerial' && mark.annotations.length === 0)).toBe(true);
    expect(await punches(t.ctx, { relationshipIds: [], from: LocalDate.parse('2026-11-09'), to: LocalDate.parse('2026-11-10') })).toEqual([]);
    expect(await punches(t.ctx, { relationshipIds: [hired.relationshipId], from: LocalDate.parse('2026-11-12'), to: LocalDate.parse('2026-11-12') })).toEqual([]);
  });
});

describe('Recorders by Country Pack', () => {
  it('serves one built-in Recorder per Establishment in Brazil', async () => {
    const t = await administrator();
    const entity = await brazilianEntity(t);
    const one = await worker(t, await hire(t, { legalEntityId: entity }));
    const two = await worker(t, await hire(t, { legalEntityId: entity }));
    const a = (await punch(one, key(1))).receipt;
    const b = (await punch(two, key(2))).receipt;
    expect(a.recorder.id).toBe(b.recorder.id);
    expect(a.recorder.classification?.code).toBe('managerial');
    expect(await recordersOf(t)).toHaveLength(1);
  });

  it('serves one per Legal Entity, with no classification, under the generic pack, and its receipt says records only', async () => {
    const t = await administrator();
    const lisbon = await portugueseEntity(t);
    const w = await worker(t, await hire(t, { legalEntityId: lisbon }));
    const result = await punch(w, key(1));
    expect(result.receipt).toMatchObject({ draft: true, timeZone: 'Europe/Lisbon', localTime: '12:00:00', recorder: { classification: null, kind: 'builtin' } });
    const [recorder] = await recordersOf(t);
    expect(recorder).toMatchObject({ establishmentId: null, classification: null, scopeKey: `legal_entity:${lisbon}` });
  });
});

describe('the Processing Registry', () => {
  it('declares the punches with their Data Class and legal basis, and exports a person\'s own with their hashes', async () => {
    const declaration = privacyDeclarations.find(item => item.declaration.activity === 'timeclock.punches')!.declaration;
    expect(declaration).toMatchObject({ dataClasses: ['time'], legalBasis: 'legal_obligation', retention: 'labour.records' });
    expect(declaration.erase).toBeUndefined();
    const { t, hired, w } = await office();
    const mark = (await punch(w, key(1))).receipt;
    const exportAs = defineQuery('test.timeclockExportPunches', (ctx, input: { personId: Id }) => declaration.export!(ctx, input.personId));
    expect(await exportAs(t.ctx, { personId: hired.personId })).toEqual({
      punches: [expect.objectContaining({ sequence: 1, relationshipId: hired.relationshipId, localDate: '2026-11-14', hash: mark.hash, prevHash: mark.prevHash })],
    });
  });
});

describe('the demo entry', () => {
  it('is refused outside a demo Organization', async () => {
    const { t, hired } = await office();
    await expect(seedDemoPunches(t.ctx, { punches: [{ personId: hired.personId, relationshipId: hired.relationshipId, punchedAt: TEST_NOW, collector: 'web' }] }))
      .rejects.toMatchObject({ code: 'domain_rule_violated', details: { rule: 'demo_only' } });
  });
});

/**
 * The `periods` kernel module through its entry point: an owner locks a period with the Timeline
 * readings it used; a later write into the locked interval leaves the pinned rows as they were and
 * records one Period Impact for the owner, who resolves it or reopens the period.
 */
import { sql } from 'drizzle-orm';
import { integer } from 'drizzle-orm/pg-core';
import { beforeAll, describe, expect, it } from 'vitest';
import { HuvelaError } from '../../../server/kernel/errors';
import { type Id, deterministicId } from '../../../server/kernel/ids';
import { loadDemo } from '../../../server/demo/runner';
import { definePeriodOwner } from '../../../server/kernel/periods';
import { Duration } from '../../../server/kernel/quantities';
import { LocalDate, manualClock } from '../../../server/kernel/time';
import { defineTimeline, timelineTable } from '../../../server/kernel/timeline';
import { type TestContext, TEST_NOW, createFixtureTables, createTestContext, expectAuditEvent, testSubjectKind } from '../../support';

const testPeriodHours = timelineTable('test_period_hours', { hours: integer('hours').notNull() });
const hours = defineTimeline({ name: 'test.period_hours', table: testPeriodHours, subject: testSubjectKind });
const payroll = definePeriodOwner({ owner: 'test-payroll', reopenPermission: 'huvela.test_payroll.reopen' });
const timeSheets = definePeriodOwner({ owner: 'test-time', reopenPermission: 'huvela.test_time.reopen' });

const d = (text: string) => LocalDate.parse(text);
const clock = manualClock(TEST_NOW);
let counter = 0;
const newSubject = (): Id => deterministicId('periods-test', `subject-${(counter += 1)}`);
const artifact = (key: string) => ({ kind: 'test_payroll_run', id: deterministicId('periods-test', key) });
let t: TestContext;

async function rejects(act: Promise<unknown>, code: string, i18nKey?: string) {
  const error = await act.then(() => null, (failure: unknown) => failure);
  expect(HuvelaError.is(error, code as never), String(error)).toBe(true);
  if (i18nKey) expect((error as HuvelaError).i18nKey).toBe(i18nKey);
}

/** A subject with 40 hours from January, and October locked by the payroll owner with that reading. */
async function lockedOctober() {
  const subjectId = newSubject();
  await hours.change(t.ctx, { subjectId, from: d('2026-01-01'), value: { hours: 40 } });
  const reading = await hours.at(t.ctx, { subjectId, date: d('2026-10-15') });
  const lock = await payroll.lock(t.ctx, { kind: 'competence', from: d('2026-10-01'), to: d('2026-11-01'), artifact: artifact(`run-${subjectId}`), uses: [reading] });
  clock.advance(Duration.of({ minutes: 1 }));
  return { subjectId, reading, lock };
}

beforeAll(async () => {
  t = await createTestContext({ clock });
  await createFixtureTables({ testPeriodHours });
  await t.db.execute(sql`select "huvela"."make_timeline"('"huvela"."test_period_hours"')`);
});

describe('locking a period', () => {
  it('pins the rows the readings name and records its audit event', async () => {
    const subjectId = newSubject();
    const row = await hours.change(t.ctx, { subjectId, from: d('2026-01-01'), value: { hours: 40 } });
    const known = await hours.at(t.ctx, { subjectId, date: d('2026-10-15') });
    const unrecorded = newSubject();
    const unknown = await hours.at(t.ctx, { subjectId: unrecorded, date: d('2026-10-15') });
    const lock = await expectAuditEvent(t, { action: 'periods.period.locked', subject: { kind: 'period_lock' } },
      () => payroll.lock(t.ctx, { kind: 'competence', from: d('2026-10-01'), to: d('2026-11-01'), artifact: artifact('run-1'), uses: [known, unknown] }));
    expect(lock).toMatchObject({
      owner: 'test-payroll', kind: 'competence', from: '2026-10-01', to: '2026-11-01', state: 'locked', reopened: null, version: 1,
      pins: [{ timeline: 'test.period_hours', subjectId, rowId: row.id }, { timeline: 'test.period_hours', subjectId: unrecorded, rowId: null }],
    });
    expect((await payroll.locks(t.ctx)).map(item => item.id)).toContain(lock.id);
    expect(await timeSheets.locks(t.ctx)).toEqual([]);
  });

  it('is refused when a reading changed since it was read', async () => {
    const subjectId = newSubject();
    await hours.change(t.ctx, { subjectId, from: d('2026-01-01'), value: { hours: 40 } });
    const stale = await hours.at(t.ctx, { subjectId, date: d('2026-10-15') });
    await hours.correct(t.ctx, { subjectId, from: d('2026-01-01'), value: { hours: 42 }, reason: 'Wrong hours' });
    await rejects(payroll.lock(t.ctx, { kind: 'competence', from: d('2026-10-01'), to: d('2026-11-01'), artifact: artifact('run-stale'), uses: [stale] }),
      'version_conflict', 'huvela.timeline.errors.reading_superseded');
  });

  it('is refused over an empty interval', async () => {
    await rejects(payroll.lock(t.ctx, { kind: 'competence', from: d('2026-10-01'), to: d('2026-10-01'), artifact: artifact('run-empty'), uses: [] }), 'invalid_input');
  });
});

describe('a write into a locked interval', () => {
  it('leaves the pinned rows unchanged and records one Period Impact for the owner', async () => {
    const { subjectId, reading, lock } = await lockedOctober();
    const corrected = await hours.correct(t.ctx, { subjectId, from: d('2026-10-01'), to: d('2026-11-01'), value: { hours: 36 }, reason: 'Reduced hours in October' });

    // What the closed artifact used is still there, as it was, and readable as known at the close.
    const asClosed = await hours.at(t.ctx, { subjectId, date: d('2026-10-15'), asKnownAt: lock.lockedAt });
    expect(asClosed).toEqual(reading);
    const { superseded } = await hours.history(t.ctx, { subjectId, includeSuperseded: true });
    expect(superseded).toContainEqual(expect.objectContaining({ id: lock.pins[0]!.rowId, from: '2026-01-01', to: null, value: { hours: 40 } }));

    const impacts = await payroll.impacts(t.ctx, { lockId: lock.id });
    expect(impacts).toEqual([expect.objectContaining({
      owner: 'test-payroll',
      lock: { id: lock.id, kind: 'competence', from: '2026-10-01', to: '2026-11-01', artifact: lock.artifact },
      timeline: 'test.period_hours',
      subjectId,
      touched: { from: '2026-10-01', to: '2026-11-01' },
      write: 'correction',
      writtenRowId: corrected.id,
      supersededRowIds: [lock.pins[0]!.rowId],
      resolution: null,
    })]);
    expect(await timeSheets.impacts(t.ctx)).toEqual([]);
  });

  it('records an impact when a subject read as unknown gets its first row inside the interval (a late hire)', async () => {
    const subjectId = newSubject();
    const unknown = await hours.at(t.ctx, { subjectId, date: d('2026-10-15') });
    const lock = await payroll.lock(t.ctx, { kind: 'competence', from: d('2026-10-01'), to: d('2026-11-01'), artifact: artifact(`run-late-${subjectId}`), uses: [unknown] });
    clock.advance(Duration.of({ minutes: 1 }));
    const written = await hours.change(t.ctx, { subjectId, from: d('2026-09-20'), value: { hours: 40 } });
    expect(await payroll.impacts(t.ctx, { lockId: lock.id })).toEqual([expect.objectContaining({
      subjectId, touched: { from: '2026-09-20', to: null }, write: 'change', writtenRowId: written.id, supersededRowIds: [],
    })]);
  });

  it('records one impact per touching write; a write outside the interval or for another subject records none', async () => {
    const { subjectId, lock } = await lockedOctober();
    await hours.change(t.ctx, { subjectId, from: d('2026-12-01'), value: { hours: 44 } });
    await hours.change(t.ctx, { subjectId: newSubject(), from: d('2026-10-01'), value: { hours: 20 } });
    expect(await payroll.impacts(t.ctx, { lockId: lock.id })).toEqual([]);
    await hours.change(t.ctx, { subjectId, from: d('2026-10-20'), value: { hours: 30 } });
    expect(await payroll.impacts(t.ctx, { lockId: lock.id })).toEqual([
      expect.objectContaining({ write: 'change', touched: { from: '2026-10-20', to: '2026-12-01' } }),
    ]);
  });

  it('is told about a retroactive Change made in another Organization never', async () => {
    const { subjectId, lock } = await lockedOctober();
    const other = await t.otherOrganization();
    await hours.change(other.ctx, { subjectId, from: d('2026-10-01'), value: { hours: 10 } });
    expect(await payroll.impacts(t.ctx, { lockId: lock.id })).toEqual([]);
  });
});

describe('resolving an impact', () => {
  it('as adjusted records its audit event, and only once', async () => {
    const { subjectId, lock } = await lockedOctober();
    await hours.change(t.ctx, { subjectId, from: d('2026-10-10'), value: { hours: 30 } });
    const [impact] = await payroll.impacts(t.ctx, { lockId: lock.id });
    await rejects(payroll.resolveImpact(t.ctx, { impactId: impact!.id, resolution: 'adjusted' }, { expectedVersion: 7 }), 'version_conflict');
    const resolved = await expectAuditEvent(t, { action: 'periods.impact.resolved', subject: { kind: 'period_impact', id: impact!.id }, reason: 'Paid in November' },
      () => payroll.resolveImpact(t.ctx, { impactId: impact!.id, resolution: 'adjusted', note: 'Paid in November' }, { expectedVersion: 1 }));
    expect(resolved.resolution).toMatchObject({ kind: 'adjusted', note: 'Paid in November' });
    expect(await payroll.impacts(t.ctx, { lockId: lock.id })).toEqual([]);
    expect(await payroll.impacts(t.ctx, { lockId: lock.id, state: 'resolved' })).toHaveLength(1);
    await rejects(payroll.resolveImpact(t.ctx, { impactId: impact!.id, resolution: 'no_effect' }), 'domain_rule_violated', 'huvela.periods.errors.already_resolved');
    await rejects(timeSheets.resolveImpact(t.ctx, { impactId: impact!.id, resolution: 'no_effect' }), 'not_found');
  });
});

describe('reopening a period', () => {
  it('needs the owner\'s Permission and a reason, is audited, and resolves the open impacts', async () => {
    const { subjectId, lock } = await lockedOctober();
    await hours.change(t.ctx, { subjectId, from: d('2026-10-10'), value: { hours: 30 } });
    await rejects(payroll.reopen(t.ctx, { lockId: lock.id, reason: 'Recalculate October' }), 'no_permission');
    t.session.grant('huvela.test_payroll.reopen');
    try {
      await rejects(payroll.reopen(t.ctx, { lockId: lock.id, reason: '' }), 'invalid_input', 'huvela.periods.errors.reason_required');
      const reopened = await expectAuditEvent(t, {
        action: 'periods.period.reopened',
        subject: { kind: 'period_lock', id: lock.id },
        reason: 'Recalculate October',
        changed: [{ field: 'period_lock.state', from: 'locked', to: 'reopened' }],
      }, () => payroll.reopen(t.ctx, { lockId: lock.id, reason: 'Recalculate October' }));
      expect(reopened).toMatchObject({ state: 'reopened', reopened: { reason: 'Recalculate October' }, version: 2 });
      expect(await payroll.impacts(t.ctx, { lockId: lock.id, state: 'all' })).toEqual([
        expect.objectContaining({ resolution: expect.objectContaining({ kind: 'reopened', note: 'Recalculate October' }) }),
      ]);
      await hours.change(t.ctx, { subjectId, from: d('2026-10-20'), value: { hours: 20 } });
      expect(await payroll.impacts(t.ctx, { lockId: lock.id })).toEqual([]);
      await rejects(payroll.reopen(t.ctx, { lockId: lock.id, reason: 'Again' }), 'domain_rule_violated', 'huvela.periods.errors.not_locked');
    }
    finally {
      t.session.revoke('huvela.test_payroll.reopen');
    }
  });
});

describe('the demo story', () => {
  it('has a Period Lock on the demo fact group with one unresolved Period Impact', async () => {
    const demoContext = await t.otherOrganization();
    const { demo, demoClosings, demoWeeklyHours } = await import('../../../server/kernel/periods/demo');
    await loadDemo(demoContext.ctx, { seeds: [{ module: 'periods', demo }] });
    const [lock] = await demoClosings.locks(demoContext.ctx);
    expect(lock).toMatchObject({ owner: 'periods', kind: 'competence', state: 'locked' });
    const impacts = await demoClosings.impacts(demoContext.ctx);
    expect(impacts).toEqual([expect.objectContaining({ lock: expect.objectContaining({ id: lock!.id }), write: 'change', resolution: null })]);
    const reading = await demoWeeklyHours.at(demoContext.ctx, { subjectId: impacts[0]!.subjectId, date: lock!.from });
    expect(reading).toMatchObject({ state: 'known', value: { label: '44 h por semana' } });
  });
});

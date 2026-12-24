/**
 * Watched Streams of the `periods` kernel module (ADR 0044) through its entry point: a lock
 * watches a declared stream for a subject; a writer reports a write of that stream in its own
 * command and every locked period watching it over an overlapping interval gets one Period Impact.
 * Also the reads across owners a writer uses before it writes: `isWatched` and `locksTouching`.
 */
import { sql } from 'drizzle-orm';
import { integer } from 'drizzle-orm/pg-core';
import { beforeAll, describe, expect, it } from 'vitest';
import { loadDemo } from '../../../server/demo/runner';
import { HuvelaError } from '../../../server/kernel/errors';
import { type CommandContext, defineCommand } from '../../../server/kernel/http';
import { type Id, deterministicId } from '../../../server/kernel/ids';
import { type StreamWrite, definePeriodOwner, defineStream, isWatched, locksTouching, reportWrite } from '../../../server/kernel/periods';
import { Duration } from '../../../server/kernel/quantities';
import { LocalDate, manualClock } from '../../../server/kernel/time';
import { defineTimeline, timelineTable } from '../../../server/kernel/timeline';
import {
  type TestContext, TEST_NOW, createFixtureTables, createTestContext, expectAuditEvent, recordTestAuditEvent, testSubjectKind,
} from '../../support';

const testWatchHours = timelineTable('test_watch_hours', { hours: integer('hours').notNull() });
const hours = defineTimeline({ name: 'test.watch_hours', table: testWatchHours, subject: testSubjectKind });
const treatment = defineStream('test-time.treatment');
const calendarDay = defineStream('test-calendar.day');
const time = definePeriodOwner({ owner: 'test-time', reopenPermission: 'huvela.test_time.reopen' });
const payroll = definePeriodOwner({ owner: 'test-payroll', reopenPermission: 'huvela.test_payroll.reopen' });

const d = (text: string) => LocalDate.parse(text);
const clock = manualClock(TEST_NOW);
let counter = 0;
const newSubject = (): Id => deterministicId('watched-streams-test', `subject-${(counter += 1)}`);
const artifact = (key: string) => ({ kind: 'test_sheet', id: deterministicId('watched-streams-test', key) });
const cause = (key: string) => ({ kind: 'treatment', id: deterministicId('watched-streams-test', `cause-${key}`) });
let t: TestContext;

/** A writer's command: records its own audit event and reports its write, as an area does. */
const writeAndReport = defineCommand('watched-streams-test.write', async (ctx: CommandContext, write: StreamWrite) => {
  await recordTestAuditEvent(ctx);
  return reportWrite(ctx, write);
});

/** A writer's command that reports and then fails: nothing it reported may stay. */
const writeAndFail = defineCommand('watched-streams-test.fail', async (ctx: CommandContext, write: StreamWrite) => {
  await recordTestAuditEvent(ctx);
  await reportWrite(ctx, write);
  throw new HuvelaError('domain_rule_violated', { message: 'The write is refused after reporting' });
});

async function rejects(act: Promise<unknown>, code: string, i18nKey?: string) {
  const error = await act.then(() => null, (failure: unknown) => failure);
  expect(HuvelaError.is(error, code as never), String(error)).toBe(true);
  if (i18nKey) expect((error as HuvelaError).i18nKey).toBe(i18nKey);
}

/** October locked by the time owner for a new subject, watching the treatment stream. */
async function watchedOctober(owner = time, key = 'october') {
  const subjectId = newSubject();
  const lock = await owner.lock(t.ctx, {
    kind: 'time_sheet', from: d('2026-10-01'), to: d('2026-11-01'), artifact: artifact(`${key}-${subjectId}`), uses: [],
    watches: [{ stream: treatment.name, subjectId }],
  });
  clock.advance(Duration.of({ minutes: 1 }));
  return { subjectId, lock };
}

const report = (subjectId: Id, from: string, to: string | null, key = 'write', stream = treatment.name) =>
  writeAndReport(t.ctx, { stream, subjectId, from: d(from), to: to === null ? null : d(to), cause: cause(key) });

beforeAll(async () => {
  t = await createTestContext({ clock });
  await createFixtureTables({ testWatchHours });
  await t.db.execute(sql`select "huvela"."make_timeline"('"huvela"."test_watch_hours"')`);
});

describe('declaring a stream', () => {
  it('takes a name of the declarative grammar, once', () => {
    expect(treatment).toEqual({ name: 'test-time.treatment' });
    expect(() => defineStream('test-time.treatment')).toThrow(TypeError);
    for (const name of ['treatment', 'test-time.declaredTime', 'test_time.treatment', 'test-time.treatment.v1', 'Test.day']) {
      expect(() => defineStream(name), name).toThrow(TypeError);
    }
    expect(defineStream('test-time.declared_time').name).toBe('test-time.declared_time');
  });
});

describe('locking with watches', () => {
  it('stores each stream and subject once, shows them on the lock and names them in the audit event', async () => {
    const subjectId = newSubject();
    const establishmentId = newSubject();
    const lock = await expectAuditEvent(t, {
      action: 'periods.period.locked',
      subject: { kind: 'period_lock' },
      changed: ['period_lock.state', 'period_lock_watch.stream', 'period_lock_watch.subject_id'],
    }, () => time.lock(t.ctx, {
      kind: 'time_sheet', from: d('2026-10-01'), to: d('2026-11-01'), artifact: artifact('watches'), uses: [],
      watches: [
        { stream: treatment.name, subjectId },
        { stream: treatment.name, subjectId },
        { stream: calendarDay.name, subjectId: establishmentId },
      ],
    }));
    expect(lock.watches).toHaveLength(2);
    expect(lock.watches).toEqual(expect.arrayContaining([
      { stream: 'test-time.treatment', subjectId },
      { stream: 'test-calendar.day', subjectId: establishmentId },
    ]));
    const listed = (await time.locks(t.ctx)).find(item => item.id === lock.id);
    expect(listed?.watches).toEqual(lock.watches);
  });

  it('is refused for a stream nobody declared', async () => {
    await rejects(time.lock(t.ctx, {
      kind: 'time_sheet', from: d('2026-10-01'), to: d('2026-11-01'), artifact: artifact('undeclared'), uses: [],
      watches: [{ stream: 'test-time.punch', subjectId: newSubject() }],
    }), 'invalid_input', 'huvela.periods.errors.unknown_stream');
  });
});

describe('reporting a write', () => {
  it('raises one Period Impact per overlapping write on the watching lock', async () => {
    const { subjectId, lock } = await watchedOctober();
    expect(await report(subjectId, '2026-10-14', '2026-10-15', 'first')).toBe(1);
    expect(await report(subjectId, '2026-09-30', null, 'second')).toBe(1);
    const impacts = await time.impacts(t.ctx, { lockId: lock.id });
    expect(impacts).toEqual([
      expect.objectContaining({
        owner: 'test-time',
        lock: expect.objectContaining({ id: lock.id, kind: 'time_sheet' }),
        timeline: null,
        stream: 'test-time.treatment',
        cause: cause('first'),
        subjectId,
        touched: { from: '2026-10-14', to: '2026-10-15' },
        write: 'report',
        writtenRowId: null,
        supersededRowIds: [],
        resolution: null,
      }),
      expect.objectContaining({ cause: cause('second'), touched: { from: '2026-09-30', to: null } }),
    ]);
  });

  it('raises none for a disjoint interval, another subject, another stream or another Organization', async () => {
    const { subjectId, lock } = await watchedOctober();
    expect(await report(subjectId, '2026-11-01', '2026-11-02')).toBe(0);
    expect(await report(subjectId, '2026-09-01', '2026-10-01')).toBe(0);
    expect(await report(newSubject(), '2026-10-10', '2026-10-11')).toBe(0);
    expect(await report(subjectId, '2026-10-10', '2026-10-11', 'day', calendarDay.name)).toBe(0);
    const other = await t.otherOrganization();
    expect(await writeAndReport(other.ctx, { stream: treatment.name, subjectId, from: d('2026-10-10'), to: d('2026-10-11'), cause: cause('other') })).toBe(0);
    expect(await time.impacts(t.ctx, { lockId: lock.id })).toEqual([]);
  });

  it('gives each of two locks watching the stream its own impact, each for its owner', async () => {
    const { subjectId, lock } = await watchedOctober();
    const payrollLock = await payroll.lock(t.ctx, {
      kind: 'competence', from: d('2026-10-01'), to: d('2026-11-01'), artifact: artifact(`run-${subjectId}`), uses: [],
      watches: [{ stream: treatment.name, subjectId }],
    });
    expect(await report(subjectId, '2026-10-20', '2026-10-21')).toBe(2);
    expect(await time.impacts(t.ctx, { lockId: lock.id })).toHaveLength(1);
    expect(await payroll.impacts(t.ctx, { lockId: payrollLock.id })).toEqual([expect.objectContaining({ owner: 'test-payroll', write: 'report' })]);
  });

  it('raises nothing on a reopened period, and the reopen resolves the reported impacts', async () => {
    const { subjectId, lock } = await watchedOctober();
    await report(subjectId, '2026-10-05', '2026-10-06');
    t.session.grant('huvela.test_time.reopen');
    try {
      await time.reopen(t.ctx, { lockId: lock.id, reason: 'Late treatment' });
    }
    finally {
      t.session.revoke('huvela.test_time.reopen');
    }
    expect(await report(subjectId, '2026-10-07', '2026-10-08')).toBe(0);
    expect(await time.impacts(t.ctx, { lockId: lock.id, state: 'all' })).toEqual([
      expect.objectContaining({ write: 'report', resolution: expect.objectContaining({ kind: 'reopened' }) }),
    ]);
  });

  it('is part of the writer\'s transaction: a write that fails leaves no impact', async () => {
    const { subjectId, lock } = await watchedOctober();
    await rejects(writeAndFail(t.ctx, { stream: treatment.name, subjectId, from: d('2026-10-05'), to: d('2026-10-06'), cause: cause('failed') }), 'domain_rule_violated');
    expect(await time.impacts(t.ctx, { lockId: lock.id })).toEqual([]);
  });

  it('a reported impact is resolved like any other', async () => {
    const { subjectId, lock } = await watchedOctober();
    await report(subjectId, '2026-10-05', '2026-10-06');
    const [impact] = await time.impacts(t.ctx, { lockId: lock.id });
    const resolved = await expectAuditEvent(t, { action: 'periods.impact.resolved', subject: { kind: 'period_impact', id: impact!.id } },
      () => time.resolveImpact(t.ctx, { impactId: impact!.id, resolution: 'no_effect', note: 'Treatment changed no quantity' }));
    expect(resolved).toMatchObject({ stream: 'test-time.treatment', resolution: { kind: 'no_effect' } });
  });

  it('refuses an undeclared stream, an empty interval and a cause that is not a kind and an id', async () => {
    const subjectId = newSubject();
    await rejects(report(subjectId, '2026-10-05', '2026-10-06', 'write', 'test-time.punch'), 'invalid_input', 'huvela.periods.errors.unknown_stream');
    await rejects(report(subjectId, '2026-10-05', '2026-10-05'), 'invalid_input');
    await rejects(writeAndReport(t.ctx, { stream: treatment.name, subjectId, from: d('2026-10-05'), to: null, cause: { kind: 'Treatment', id: newSubject() } }), 'invalid_input');
  });
});

describe('Timeline pins beside watches', () => {
  it('behave as before: a Timeline write raises an impact with no stream or cause', async () => {
    const subjectId = newSubject();
    await hours.change(t.ctx, { subjectId, from: d('2026-01-01'), value: { hours: 40 } });
    const reading = await hours.at(t.ctx, { subjectId, date: d('2026-10-15') });
    const lock = await time.lock(t.ctx, {
      kind: 'time_sheet', from: d('2026-10-01'), to: d('2026-11-01'), artifact: artifact('pins-and-watches'), uses: [reading],
      watches: [{ stream: treatment.name, subjectId }],
    });
    clock.advance(Duration.of({ minutes: 1 }));
    const written = await hours.change(t.ctx, { subjectId, from: d('2026-10-10'), value: { hours: 30 } });
    expect(await time.impacts(t.ctx, { lockId: lock.id })).toEqual([expect.objectContaining({
      timeline: 'test.watch_hours', stream: null, cause: null, write: 'change', writtenRowId: written.id,
    })]);
  });
});

describe('isWatched', () => {
  it('answers across owners for a stream, subject and interval, only while a period is locked', async () => {
    const subjectId = newSubject();
    const watched = (from: string, to: string | null, stream = treatment.name, subject = subjectId) =>
      isWatched(t.ctx, { stream, subjectId: subject, interval: { from: d(from), to: to === null ? null : d(to) } });
    expect(await watched('2026-10-01', null)).toBe(false);
    const lock = await payroll.lock(t.ctx, {
      kind: 'competence', from: d('2026-10-01'), to: d('2026-11-01'), artifact: artifact(`is-watched-${subjectId}`), uses: [],
      watches: [{ stream: treatment.name, subjectId }],
    });
    expect(await watched('2026-10-31', '2026-11-01')).toBe(true);
    expect(await watched('2026-01-01', null)).toBe(true);
    expect(await watched('2026-11-01', null)).toBe(false);
    expect(await watched('2026-10-01', '2026-11-01', calendarDay.name)).toBe(false);
    expect(await watched('2026-10-01', '2026-11-01', treatment.name, newSubject())).toBe(false);
    t.session.grant('huvela.test_payroll.reopen');
    try {
      await payroll.reopen(t.ctx, { lockId: lock.id, reason: 'Recalculate' });
    }
    finally {
      t.session.revoke('huvela.test_payroll.reopen');
    }
    expect(await watched('2026-10-01', '2026-11-01')).toBe(false);
  });

  it('refuses an undeclared stream and an empty interval', async () => {
    await rejects(isWatched(t.ctx, { stream: 'test-time.punch', subjectId: newSubject(), interval: { from: d('2026-10-01'), to: null } }),
      'invalid_input', 'huvela.periods.errors.unknown_stream');
    await rejects(isWatched(t.ctx, { stream: treatment.name, subjectId: newSubject(), interval: { from: d('2026-10-02'), to: d('2026-10-01') } }), 'invalid_input');
  });
});

describe('locksTouching', () => {
  it('lists the locked periods of every owner that pinned the subject and meet the interval', async () => {
    const subjectId = newSubject();
    await hours.change(t.ctx, { subjectId, from: d('2026-01-01'), value: { hours: 40 } });
    const september = await hours.at(t.ctx, { subjectId, date: d('2026-09-15') });
    const october = await hours.at(t.ctx, { subjectId, date: d('2026-10-15') });
    const other = newSubject();
    const otherReading = await hours.at(t.ctx, { subjectId: other, date: d('2026-10-15') });
    const payrollSeptember = await payroll.lock(t.ctx, { kind: 'competence', from: d('2026-09-01'), to: d('2026-10-01'), artifact: artifact(`touch-sep-${subjectId}`), uses: [september] });
    const payrollOctober = await payroll.lock(t.ctx, { kind: 'competence', from: d('2026-10-01'), to: d('2026-11-01'), artifact: artifact(`touch-oct-${subjectId}`), uses: [october, otherReading] });
    const timeOctober = await time.lock(t.ctx, { kind: 'time_sheet', from: d('2026-10-01'), to: d('2026-11-01'), artifact: artifact(`touch-time-${subjectId}`), uses: [october] });
    const touching = (from: string, to: string | null, subject = subjectId, timeline = 'test.watch_hours') =>
      locksTouching(t.ctx, { timeline, subjectId: subject, interval: { from: d(from), to: to === null ? null : d(to) } });

    expect(await touching('2026-09-20', '2026-10-05')).toEqual([
      { lockId: payrollSeptember.id, owner: 'test-payroll', kind: 'competence', from: '2026-09-01', to: '2026-10-01', artifact: payrollSeptember.artifact },
      { lockId: payrollOctober.id, owner: 'test-payroll', kind: 'competence', from: '2026-10-01', to: '2026-11-01', artifact: payrollOctober.artifact },
      { lockId: timeOctober.id, owner: 'test-time', kind: 'time_sheet', from: '2026-10-01', to: '2026-11-01', artifact: timeOctober.artifact },
    ]);
    expect((await touching('2026-10-15', null)).map(touch => touch.lockId)).toEqual([payrollOctober.id, timeOctober.id]);
    expect(await touching('2026-11-01', null)).toEqual([]);
    expect(await touching('2026-10-01', '2026-11-01', subjectId, 'test.other_timeline')).toEqual([]);
    // A subject read as unknown is pinned too: a late first row there would touch the lock.
    expect((await touching('2026-10-01', '2026-11-01', other)).map(touch => touch.lockId)).toEqual([payrollOctober.id]);
    expect(await touching('2026-10-01', '2026-11-01', newSubject())).toEqual([]);
  });

  it('refuses an empty interval', async () => {
    await rejects(locksTouching(t.ctx, { timeline: 'test.watch_hours', subjectId: newSubject(), interval: { from: d('2026-10-01'), to: d('2026-10-01') } }), 'invalid_input');
  });
});

describe('the demo story', () => {
  it('has its Period Lock watch the demo stream for the employee persona', async () => {
    const demoContext = await t.otherOrganization();
    const { demo, demoClosings, demoTimeMarks } = await import('../../../server/kernel/periods/demo');
    await loadDemo(demoContext.ctx, { seeds: [{ module: 'periods', demo }] });
    const [lock] = await demoClosings.locks(demoContext.ctx);
    expect(lock?.watches).toEqual([{ stream: demoTimeMarks.name, subjectId: expect.any(String) }]);
    expect(await isWatched(demoContext.ctx, { stream: demoTimeMarks.name, subjectId: lock!.watches[0]!.subjectId, interval: { from: lock!.from, to: lock!.to } })).toBe(true);
  });
});

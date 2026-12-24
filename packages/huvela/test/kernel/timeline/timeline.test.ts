/**
 * The `timeline` kernel module through its entry point, on a Timeline table this test creates:
 * Changes, Corrections, cancellations, "as known at", `unknown`, origins, and the database guard
 * that re-checks non-overlap.
 */
import { and, eq, sql } from 'drizzle-orm';
import { integer, text } from 'drizzle-orm/pg-core';
import { beforeAll, describe, expect, it } from 'vitest';
import { HuvelaError } from '../../../server/kernel/errors';
import { type Id, deterministicId } from '../../../server/kernel/ids';
import { Duration } from '../../../server/kernel/quantities';
import { type Instant, LocalDate, manualClock } from '../../../server/kernel/time';
import { defineTimeline, timelineTable } from '../../../server/kernel/timeline';
import { type TestContext, TEST_NOW, createFixtureTables, createTestContext, expectAuditEvent, testSubjectKind } from '../../support';

const testWeeklyHours = timelineTable('test_weekly_hours', {
  hours: integer('hours').notNull(),
  note: text('note'),
});

/** A Timeline table whose migration forgot the guard. */
const testUnguarded = timelineTable('test_unguarded', { hours: integer('hours').notNull() });

const weeklyHours = defineTimeline({ name: 'test.weekly_hours', table: testWeeklyHours, subject: testSubjectKind });
const strictHours = defineTimeline({ name: 'test.strict_hours', table: testWeeklyHours, subject: testSubjectKind, originRequired: true });
const unguarded = defineTimeline({ name: 'test.unguarded', table: testUnguarded, subject: testSubjectKind });

const d = (text: string) => LocalDate.parse(text);
let counter = 0;
const newSubject = (): Id => deterministicId('timeline-test', `subject-${(counter += 1)}`);
const clock = manualClock(TEST_NOW);
const tick = () => clock.advance(Duration.of({ minutes: 1 }));
let t: TestContext;

async function rejects(act: Promise<unknown>, code: string, i18nKey?: string) {
  const error = await act.then(() => null, (failure: unknown) => failure);
  expect(HuvelaError.is(error, code as never), String(error)).toBe(true);
  if (i18nKey) expect((error as HuvelaError).i18nKey).toBe(i18nKey);
}

/** The database's own message for a refused statement (Drizzle wraps it as the cause). */
async function refusal(act: Promise<unknown>): Promise<string> {
  const error = await act.then(() => null, (failure: unknown) => failure);
  expect(error, 'the statement was refused').toBeInstanceOf(Error);
  const cause = (error as Error).cause;
  return cause instanceof Error ? cause.message : (error as Error).message;
}

const valueAt = async (subjectId: Id, date: string, asKnownAt?: Instant) => {
  const reading = await weeklyHours.at(t.ctx, { subjectId, date: d(date), ...(asKnownAt ? { asKnownAt } : {}) });
  return reading.state === 'known' ? reading.value.hours : 'unknown';
};

beforeAll(async () => {
  t = await createTestContext({ clock });
  await createFixtureTables({ testWeeklyHours, testUnguarded });
  await t.db.execute(sql`select "huvela"."make_timeline"('"huvela"."test_weekly_hours"')`);
});

describe('a Change', () => {
  it('closes the previous row at its date and records its audit event', async () => {
    const subjectId = newSubject();
    await weeklyHours.change(t.ctx, { subjectId, from: d('2026-01-01'), value: { hours: 40 } });
    tick();
    const entry = await expectAuditEvent(t, {
      action: 'test.weekly_hours.changed',
      subject: { kind: 'test_subject', id: subjectId },
      reason: 'New contract',
      changed: ['test_weekly_hours.valid_from', 'test_weekly_hours.hours'],
    }, () => weeklyHours.change(t.ctx, { subjectId, from: d('2026-03-01'), value: { hours: 44, note: 'contract' }, reason: 'New contract' }));
    expect(entry).toMatchObject({ from: '2026-03-01', to: null, value: { hours: 44, note: 'contract' }, kind: 'change', reason: 'New contract', origin: null });

    expect(await valueAt(subjectId, '2026-02-28')).toBe(40);
    expect(await valueAt(subjectId, '2026-03-01')).toBe(44);
    const history = await weeklyHours.history(t.ctx, { subjectId });
    expect(history.knownFrom).toBe('2026-01-01');
    expect(history.rows.map(row => [row.from, row.to, row.value.hours])).toEqual([['2026-01-01', '2026-03-01', 40], ['2026-03-01', null, 44]]);
  });

  it('dated in the future is not current until its date; nothing activates it', async () => {
    const subjectId = newSubject();
    await weeklyHours.change(t.ctx, { subjectId, from: d('2026-01-01'), value: { hours: 40 } });
    await weeklyHours.change(t.ctx, { subjectId, from: d('2026-12-01'), value: { hours: 36 } });
    expect(await valueAt(subjectId, '2026-11-14')).toBe(40);
    expect(await valueAt(subjectId, '2026-12-01')).toBe(36);
  });

  it('between two rows holds until the next Change', async () => {
    const subjectId = newSubject();
    await weeklyHours.change(t.ctx, { subjectId, from: d('2026-01-01'), value: { hours: 40 } });
    await weeklyHours.change(t.ctx, { subjectId, from: d('2026-09-01'), value: { hours: 30 } });
    await weeklyHours.change(t.ctx, { subjectId, from: d('2026-05-01'), value: { hours: 44 } });
    const history = await weeklyHours.history(t.ctx, { subjectId });
    expect(history.rows.map(row => [row.from, row.to, row.value.hours])).toEqual([
      ['2026-01-01', '2026-05-01', 40], ['2026-05-01', '2026-09-01', 44], ['2026-09-01', null, 30],
    ]);
  });

  it('refuses a value column the table does not have', async () => {
    await rejects(weeklyHours.change(t.ctx, { subjectId: newSubject(), from: d('2026-01-01'), value: { hours: 40, salary: 1 } as never }), 'invalid_input');
  });
});

describe('a Correction', () => {
  it('supersedes the wrong row and keeps it; "as known at" returns what was believed before', async () => {
    const subjectId = newSubject();
    await weeklyHours.change(t.ctx, { subjectId, from: d('2026-01-01'), value: { hours: 40 } });
    await weeklyHours.change(t.ctx, { subjectId, from: d('2026-06-01'), value: { hours: 44 } });
    tick();
    const before = clock.now();
    tick();
    const corrected = await expectAuditEvent(t, {
      action: 'test.weekly_hours.corrected',
      subject: { id: subjectId },
      reason: 'Typed 40 instead of 42',
    }, () => weeklyHours.correct(t.ctx, { subjectId, from: d('2026-01-01'), value: { hours: 42 }, reason: 'Typed 40 instead of 42' }));
    expect(corrected).toMatchObject({ from: '2026-01-01', to: '2026-06-01', kind: 'correction', value: { hours: 42 } });

    expect(await valueAt(subjectId, '2026-03-01')).toBe(42);
    expect(await valueAt(subjectId, '2026-03-01', before)).toBe(40);
    expect(await valueAt(subjectId, '2026-07-01')).toBe(44);

    const history = await weeklyHours.history(t.ctx, { subjectId, includeSuperseded: true });
    expect(history.rows.map(row => [row.from, row.to, row.value.hours, row.kind])).toEqual([
      ['2026-01-01', '2026-06-01', 42, 'correction'], ['2026-06-01', null, 44, 'change'],
    ]);
    expect(history.superseded).toContainEqual(expect.objectContaining({
      from: '2026-01-01', to: '2026-06-01', value: { hours: 40, note: null }, kind: 'change', supersededBy: corrected.id,
    }));
    const then = await weeklyHours.history(t.ctx, { subjectId, asKnownAt: before });
    expect(then.rows.map(row => row.value.hours)).toEqual([40, 44]);
  });

  it('over part of a row restates the rest with the old value', async () => {
    const subjectId = newSubject();
    await weeklyHours.change(t.ctx, { subjectId, from: d('2026-01-01'), value: { hours: 40 } });
    await weeklyHours.correct(t.ctx, { subjectId, from: d('2026-02-01'), to: d('2026-03-01'), value: { hours: 20 }, reason: 'Part-time in February' });
    const history = await weeklyHours.history(t.ctx, { subjectId });
    expect(history.rows.map(row => [row.from, row.to, row.value.hours])).toEqual([
      ['2026-01-01', '2026-02-01', 40], ['2026-02-01', '2026-03-01', 20], ['2026-03-01', null, 40],
    ]);
  });

  it('needs a reason, and something recorded to correct', async () => {
    const subjectId = newSubject();
    await weeklyHours.change(t.ctx, { subjectId, from: d('2026-01-01'), value: { hours: 40 } });
    await rejects(weeklyHours.correct(t.ctx, { subjectId, from: d('2026-01-01'), value: { hours: 42 }, reason: ' ' }), 'invalid_input', 'huvela.timeline.errors.reason_required');
    await rejects(weeklyHours.correct(t.ctx, { subjectId, from: d('2025-06-01'), value: { hours: 42 }, reason: 'x' }), 'domain_rule_violated', 'huvela.timeline.errors.nothing_to_correct');
  });
});

describe('cancelling a future Change', () => {
  it('removes it, lets the previous value run on, and records its audit event', async () => {
    const subjectId = newSubject();
    await weeklyHours.change(t.ctx, { subjectId, from: d('2026-01-01'), value: { hours: 40 } });
    await weeklyHours.change(t.ctx, { subjectId, from: d('2027-01-01'), value: { hours: 36 } });
    await expectAuditEvent(t, { action: 'test.weekly_hours.change_cancelled', reason: 'Transfer withdrawn' },
      () => weeklyHours.cancelFuture(t.ctx, { subjectId, from: d('2027-01-01'), reason: 'Transfer withdrawn' }));
    expect(await valueAt(subjectId, '2027-02-01')).toBe(40);
    const history = await weeklyHours.history(t.ctx, { subjectId });
    expect(history.rows.map(row => [row.from, row.to])).toEqual([['2026-01-01', null]]);
  });

  it('is refused once the Change has taken effect', async () => {
    const subjectId = newSubject();
    await weeklyHours.change(t.ctx, { subjectId, from: d('2026-01-01'), value: { hours: 40 } });
    await weeklyHours.change(t.ctx, { subjectId, from: d('2026-11-01'), value: { hours: 36 } });
    await rejects(weeklyHours.cancelFuture(t.ctx, { subjectId, from: d('2026-11-01'), reason: 'Too late' }), 'domain_rule_violated', 'huvela.timeline.errors.not_in_future');
  });
});

describe('unknown', () => {
  it('is the value before the first row, with the date the Timeline is known from', async () => {
    const subjectId = newSubject();
    await weeklyHours.change(t.ctx, { subjectId, from: d('2026-03-01'), value: { hours: 40 }, origin: { importRunId: deterministicId('timeline-test', 'run') } });
    expect(await weeklyHours.at(t.ctx, { subjectId, date: d('2026-02-28') }))
      .toEqual({ state: 'unknown', timeline: 'test.weekly_hours', subjectId, knownFrom: '2026-03-01' });
  });

  it('is the value of a subject with no row', async () => {
    const subjectId = newSubject();
    expect(await weeklyHours.at(t.ctx, { subjectId, date: d('2026-02-28') })).toEqual({ state: 'unknown', timeline: 'test.weekly_hours', subjectId, knownFrom: null });
    expect(await weeklyHours.history(t.ctx, { subjectId })).toEqual({ timeline: 'test.weekly_hours', subjectId, knownFrom: null, rows: [], superseded: [] });
  });

  it('is the value as known at an instant before the first recording', async () => {
    const subjectId = newSubject();
    const before = clock.now();
    tick();
    await weeklyHours.change(t.ctx, { subjectId, from: d('2026-01-01'), value: { hours: 40 } });
    expect(await weeklyHours.at(t.ctx, { subjectId, date: d('2026-06-01'), asKnownAt: before })).toMatchObject({ state: 'unknown', knownFrom: null });
    expect(await valueAt(subjectId, '2026-06-01')).toBe(40);
  });

  it('is given per subject by the batched read', async () => {
    const [known, late, none] = [newSubject(), newSubject(), newSubject()];
    await weeklyHours.change(t.ctx, { subjectId: known, from: d('2026-01-01'), value: { hours: 40 } });
    await weeklyHours.change(t.ctx, { subjectId: late, from: d('2026-09-01'), value: { hours: 30 } });
    const readings = await weeklyHours.atMany(t.ctx, { subjectIds: [known, late, none], date: d('2026-06-01') });
    expect(readings.get(known)).toMatchObject({ state: 'known', value: { hours: 40 } });
    expect(readings.get(late)).toEqual({ state: 'unknown', timeline: 'test.weekly_hours', subjectId: late, knownFrom: '2026-09-01' });
    expect(readings.get(none)).toEqual({ state: 'unknown', timeline: 'test.weekly_hours', subjectId: none, knownFrom: null });
  });

  it('is what another Organization reads', async () => {
    const subjectId = newSubject();
    await weeklyHours.change(t.ctx, { subjectId, from: d('2026-01-01'), value: { hours: 40 } });
    const other = await t.otherOrganization();
    expect(await weeklyHours.at(other.ctx, { subjectId, date: d('2026-06-01') })).toMatchObject({ state: 'unknown', knownFrom: null });
  });
});

describe('origins', () => {
  const movementId = deterministicId('timeline-test', 'movement');
  const importRunId = deterministicId('timeline-test', 'import-run');

  it('are at most one: a write with both is refused, and so is a direct insert', async () => {
    const subjectId = newSubject();
    await rejects(weeklyHours.change(t.ctx, { subjectId, from: d('2026-01-01'), value: { hours: 40 }, origin: { movementId, importRunId } as never }), 'invalid_input', 'huvela.timeline.errors.two_origins');
    expect(await refusal(t.db.insert(testWeeklyHours).values({
      organizationId: t.organization.id, subjectId, validFrom: d('2026-01-01'), recordedAt: TEST_NOW, recordedBy: 'someone', kind: 'change', hours: 40, movementId, importRunId,
    }))).toMatch(/test_weekly_hours_one_origin_check/);
  });

  it('are required on a Timeline declared so', async () => {
    const subjectId = newSubject();
    await rejects(strictHours.change(t.ctx, { subjectId, from: d('2026-01-01'), value: { hours: 40 } }), 'invalid_input', 'huvela.timeline.errors.origin_required');
    await strictHours.change(t.ctx, { subjectId, from: d('2026-01-01'), value: { hours: 40 }, origin: { importRunId } });
    await rejects(strictHours.correct(t.ctx, { subjectId, from: d('2026-01-01'), value: { hours: 42 }, reason: 'x' }), 'invalid_input', 'huvela.timeline.errors.origin_required');
  });

  it('are returned by history, row by row; a restated row keeps its origin', async () => {
    const subjectId = newSubject();
    await weeklyHours.change(t.ctx, { subjectId, from: d('2026-01-01'), value: { hours: 40 }, origin: { importRunId } });
    await weeklyHours.change(t.ctx, { subjectId, from: d('2026-05-01'), value: { hours: 44 }, origin: { movementId } });
    const history = await weeklyHours.history(t.ctx, { subjectId });
    expect(history.rows.map(row => row.origin)).toEqual([{ importRunId }, { movementId }]);
  });
});

describe('the database guard', () => {
  it('lets concurrent writers of one subject create no overlap', async () => {
    const subjectId = newSubject();
    await weeklyHours.change(t.ctx, { subjectId, from: d('2026-01-01'), value: { hours: 40 } });
    await Promise.all([
      weeklyHours.change(t.ctx, { subjectId, from: d('2026-04-01'), value: { hours: 44 } }),
      weeklyHours.change(t.ctx, { subjectId, from: d('2026-04-01'), value: { hours: 36 } }),
      weeklyHours.change(t.ctx, { subjectId, from: d('2026-08-01'), value: { hours: 30 } }),
    ]);
    const { rows } = await weeklyHours.history(t.ctx, { subjectId });
    expect(rows.map(row => [row.from, row.to])).toEqual([['2026-01-01', '2026-04-01'], ['2026-04-01', '2026-08-01'], ['2026-08-01', null]]);
  });

  it('refuses a direct insert that overlaps a believed row', async () => {
    const subjectId = newSubject();
    await weeklyHours.change(t.ctx, { subjectId, from: d('2026-01-01'), value: { hours: 40 } });
    expect(await refusal(t.db.insert(testWeeklyHours).values({
      organizationId: t.organization.id, subjectId, validFrom: d('2026-06-01'), validTo: d('2026-07-01'), recordedAt: TEST_NOW, recordedBy: 'someone', kind: 'change', hours: 10,
    }))).toMatch(/overlaps/);
  });

  it('refuses any update but a supersession, and any delete', async () => {
    const subjectId = newSubject();
    const entry = await weeklyHours.change(t.ctx, { subjectId, from: d('2026-01-01'), value: { hours: 40 } });
    const row = and(eq(testWeeklyHours.organizationId, t.organization.id), eq(testWeeklyHours.id, entry.id));
    expect(await refusal(t.db.update(testWeeklyHours).set({ hours: 41 }).where(row))).toMatch(/only superseded/);
    expect(await refusal(t.db.update(testWeeklyHours).set({ supersededAt: TEST_NOW, validTo: d('2026-02-01') }).where(row))).toMatch(/only superseded/);
    expect(await refusal(t.db.delete(testWeeklyHours).where(row))).toMatch(/only superseded/);
  });

  it('must be installed: a Timeline table whose migration forgot it is refused', async () => {
    await expect(unguarded.change(t.ctx, { subjectId: newSubject(), from: d('2026-01-01'), value: { hours: 40 } })).rejects.toThrow(/make_timeline/);
  });
});

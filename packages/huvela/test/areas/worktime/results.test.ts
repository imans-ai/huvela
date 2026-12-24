/**
 * The `results` group of `worktime` through the area's entry point: days computed from the
 * marks and the Expected Day and stored, a new mark, a calendar day and a Company Policy that dirty
 * and recompute, a pinned day never rewritten, acknowledgements kept across recomputation and
 * voided when the marks change, "no absence" for a day without marks, the board and the statement,
 * typed errors and audit events.
 */
import { and, eq } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';
import {
  type AbsenceInterval, acknowledgeFindings, dayResult, exceptions, myAttention, myDay, myStatement, registerAbsenceSource, reportDay, reportStatement,
  saveWorktimeResultSettings, teamAttention, teamBoard, worktimeResultSettings,
} from '../../../server/areas/worktime';
import { worktimeDayResult, worktimeDirtyMark, worktimeFindingAck } from '../../../server/areas/worktime/results/schema';
import { addCalendarDay } from '../../../server/kernel/calendar';
import { setCompanyPolicy } from '../../../server/kernel/rules';
import { LocalDate } from '../../../server/kernel/time';
import { auditEventsOf, expectAuditEvent } from '../../support';
import { type ResultsWorld, punchAt, resultsWorld, settle, sp } from './results-world';

const day = (text: string) => LocalDate.parse(text);
const MONDAY = '2026-11-09';
const TUESDAY = '2026-11-10';
const WEDNESDAY = '2026-11-11';
const THURSDAY = '2026-11-12';

/** A full office day of the report: in and out around the hour of break. */
const officeDay = (w: ResultsWorld, date: string, entry = '08:00', exit = '17:00', back = '13:00') =>
  punchAt(w, sp(date, entry), sp(date, '12:00'), sp(date, back), sp(date, exit));

const storedRow = async (w: ResultsWorld, date: string) => (await w.t.db.select().from(worktimeDayResult).where(and(
  eq(worktimeDayResult.organizationId, w.t.organization.id),
  eq(worktimeDayResult.relationshipId, w.report.relationshipId),
  eq(worktimeDayResult.operationalDay, day(date)),
)))[0] ?? null;

const acksOf = (w: ResultsWorld) => w.t.db.select().from(worktimeFindingAck).where(eq(worktimeFindingAck.organizationId, w.t.organization.id));
const dirtyOf = (w: ResultsWorld) => w.t.db.select().from(worktimeDirtyMark).where(eq(worktimeDirtyMark.organizationId, w.t.organization.id));

/** The finding of a kind on the report's day, as the manager sees it. */
async function findingOn(w: ResultsWorld, date: string, kind: string) {
  const view = await reportDay(w.managerSession.ctx, { relationshipId: w.report.relationshipId, date: day(date) });
  const found = view.findings.find(item => item.kind === kind);
  if (!found) throw new Error(`No ${kind} on ${date}: ${JSON.stringify(view.findings.map(item => item.kind))}`);
  return found;
}

const acknowledge = (w: ResultsWorld, date: string, finding: { kind: string; anchor: string; fingerprint: string }, note: string | null = null) =>
  acknowledgeFindings(w.managerSession.ctx, { lens: 'team', relationshipId: w.report.relationshipId, items: [{ date: day(date), ...finding }], note });

describe('computing and storing a day', () => {
  it('applies an audited Organization severity override to open results and refuses a lower floor', async () => {
    const w = await resultsWorld();
    await officeDay(w, TUESDAY, '08:03', '17:02');
    await settle(w);
    expect((await worktimeResultSettings(w.t.ctx, {})).graceHours).toBe(48);
    await expect(saveWorktimeResultSettings(w.t.ctx, { graceHours: 24, severities: { odd_marks: 'warning' } }, { expectedVersion: 0 })).rejects.toMatchObject({ code: 'invalid_input' });
    await expectAuditEvent(w.t, { action: 'worktime.result_setting.saved', subject: { kind: 'worktime_result_setting' } },
      () => saveWorktimeResultSettings(w.t.ctx, { graceHours: 24, severities: { within_tolerance: 'warning' } }, { expectedVersion: 0 }));
    expect(await findingOn(w, TUESDAY, 'within_tolerance')).toMatchObject({ severity: 'warning' });
  });

  it('classifies a day of marks against the Expected Day, with the pack and what it pinned', async () => {
    const w = await resultsWorld();
    await officeDay(w, TUESDAY, '08:03', '17:02');
    const view = await dayResult(w.t.ctx, { relationshipId: w.report.relationshipId, date: day(TUESDAY) });
    expect(view).toMatchObject({
      relationshipId: w.report.relationshipId,
      date: TUESDAY,
      fresh: 'computed',
      completeness: 'settled',
      state: 'complete',
      // Within the tolerance: neither discounted nor paid, so no lateness, deficit or overtime.
      quantities: { regular: 7 * 3600 + 59 * 60, expected: 8 * 3600, break_taken: 3600 },
      manifest: { pack: { code: 'br' }, algorithm: 'br-worktime-2026.1' },
    });
    expect(view.quantities).not.toHaveProperty('deficit');
    expect(view.marks).toHaveLength(4);
    expect(view.expected).toMatchObject({ state: 'known', kind: 'work', contractualSeconds: 8 * 3600 });
    expect(view.findings.map(item => item.kind)).toEqual(['within_tolerance']);
    expect(view.manifest.parameters.find(pin => pin.key === 'worktime.tolerance_per_mark')).toMatchObject({ status: 'resolved', value: 300 });
  });

  it('stores the days a punch dirties, and a new mark recomputes them as a new revision', async () => {
    const w = await resultsWorld();
    await punchAt(w, sp(MONDAY, '08:00'), sp(MONDAY, '12:00'), sp(MONDAY, '13:00'));
    await expectAuditEvent(w.t, { action: 'worktime.results.recomputed', subject: { kind: 'legal_entity', id: w.legalEntityId } }, () => settle(w));
    const first = await storedRow(w, MONDAY);
    expect(first).toMatchObject({ revision: 1, completeness: 'settled', blocking: 1 });
    expect(first!.content.findings.map(item => item.kind)).toContain('odd_marks');
    expect(await dirtyOf(w)).toEqual([]);

    // The forgotten exit is punched late: the day is dirtied, recomputed and its revision moves on.
    await punchAt(w, sp(MONDAY, '17:00'));
    await settle(w);
    const second = await storedRow(w, MONDAY);
    expect(second).toMatchObject({ id: first!.id, revision: 2, blocking: 0 });
    expect(second!.content.quantities).toMatchObject({ regular: 8 * 3600 });
    expect(second!.content.findings.map(item => item.kind)).not.toContain('odd_marks');
  });

  it('never rewrites a day a closing pinned, and reads it as stored', async () => {
    const w = await resultsWorld();
    await punchAt(w, sp(MONDAY, '08:00'), sp(MONDAY, '12:00'), sp(MONDAY, '13:00'));
    await settle(w);
    const pinned = await storedRow(w, MONDAY);
    await w.t.db.update(worktimeDayResult).set({ sheetId: w.report.relationshipId }).where(eq(worktimeDayResult.id, pinned!.id));
    await punchAt(w, sp(MONDAY, '17:00'));
    await settle(w);
    expect(await storedRow(w, MONDAY)).toMatchObject({ revision: 1, inputsHash: pinned!.inputsHash, blocking: 1 });
    const view = await dayResult(w.t.ctx, { relationshipId: w.report.relationshipId, date: day(MONDAY) });
    expect(view).toMatchObject({ fresh: 'stored', revision: 1 });
    expect(view.marks).toHaveLength(3);
  });

  it('dirties the open days a calendar day or a Company Policy reaches', async () => {
    const w = await resultsWorld();
    await officeDay(w, TUESDAY);
    await settle(w);
    expect(await storedRow(w, TUESDAY)).toMatchObject({ revision: 1 });

    await addCalendarDay(w.t.ctx, { legalEntityId: w.legalEntityId, date: day(TUESDAY), kind: 'employer_observed', label: 'Dia da empresa' });
    await settle(w);
    const holiday = await storedRow(w, TUESDAY);
    expect(holiday).toMatchObject({ revision: 2 });
    expect(holiday!.content.findings.map(item => item.kind)).toContain('work_on_holiday');

    await setCompanyPolicy(w.t.ctx, { legalEntityId: w.legalEntityId, parameterKey: 'worktime.daily_overtime_max', from: day('2026-01-01'), value: 3600 });
    await settle(w);
    const policy = await storedRow(w, TUESDAY);
    expect(policy).toMatchObject({ revision: 3 });
    expect(policy!.manifest.parameters.find(pin => pin.key === 'worktime.daily_overtime_max')).toMatchObject({ value: 3600, source: 'company_policy' });
  });
});

describe('a day without marks', () => {
  it('blocks closing until a manager says "no absence", which holds across recomputation and is voided when a mark arrives', async () => {
    const w = await resultsWorld();
    await officeDay(w, TUESDAY);
    await settle(w);
    const missing = await findingOn(w, WEDNESDAY, 'no_marks_expected_day');
    expect(missing).toMatchObject({ severity: 'blocks_closing', acknowledgeable: true, acknowledged: false });

    const done = await expectAuditEvent(w.t, {
      action: 'worktime.findings.acknowledged',
      subject: { kind: 'employment_relationship', id: w.report.relationshipId },
      reason: 'Estava em treinamento externo',
    }, () => acknowledge(w, WEDNESDAY, missing, 'Estava em treinamento externo'));
    expect(done).toEqual({ acknowledged: 1 });
    expect(await findingOn(w, WEDNESDAY, 'no_marks_expected_day')).toMatchObject({ acknowledged: true });
    expect((await teamAttention(w.managerSession.ctx, {})).filter(row => row.date === WEDNESDAY)).toEqual([]);
    expect(await acknowledge(w, WEDNESDAY, missing)).toEqual({ acknowledged: 0 });

    // A mark on the day changes its marks: the finding goes and the acknowledgement no longer holds.
    await punchAt(w, sp(WEDNESDAY, '09:00'));
    await settle(w);
    const [ack] = await acksOf(w);
    expect(ack).toMatchObject({ kind: 'no_marks_expected_day', operationalDay: WEDNESDAY, note: 'Estava em treinamento externo' });
    expect(ack!.voidedAt).not.toBeNull();
    expect((await findingOn(w, WEDNESDAY, 'odd_marks')).acknowledged).toBe(false);
  });

  it('is settled by an Absence time off settled, not by a provisional one; an unjustified one loses the week\'s paid rest', async () => {
    const w = await resultsWorld();
    const absence = (date: string, reasonClass: string, provisional: boolean): AbsenceInterval => ({
      relationshipId: w.report.relationshipId, date: day(date), wholeDay: true, from: null, to: null, paid: reasonClass !== 'unjustified', countsAsWorked: false,
      reasonClass, sourceRef: `time-off:${date}`, provisional,
    });
    const unregister = registerAbsenceSource({
      id: 'results-test.absences',
      excused: async (_ctx, input) => ({ state: 'known', intervals: input.relationshipIds.includes(w.report.relationshipId) ? [absence(WEDNESDAY, 'unjustified', false), absence(THURSDAY, 'sick_leave', true)] : [] }),
    });
    try {
      w.clock.set(sp('2026-11-16', '12:00'));
      await officeDay(w, MONDAY);
      await settle(w);
      const kinds = async (date: string) => (await reportDay(w.managerSession.ctx, { relationshipId: w.report.relationshipId, date: day(date) })).findings.map(item => item.kind);
      expect(await kinds(WEDNESDAY)).not.toContain('no_marks_expected_day');
      expect(await kinds(THURSDAY)).toContain('no_marks_expected_day');
      expect(await kinds('2026-11-13')).toContain('no_marks_expected_day');
      const statement = await reportStatement(w.managerSession.ctx, { relationshipId: w.report.relationshipId, month: '2026-11' });
      expect(statement.weeks.find(item => item.from === MONDAY)?.quantities).toMatchObject({ weekly_rest_lost_days: 1 });
      expect(statement.totals).toMatchObject({ weekly_rest_lost_days: 1 });
    }
    finally {
      unregister();
    }
  });

  it('is not raised while the day is provisional', async () => {
    const w = await resultsWorld();
    w.clock.set(sp(THURSDAY, '20:00'));
    const view = await reportDay(w.managerSession.ctx, { relationshipId: w.report.relationshipId, date: day(THURSDAY) });
    expect(view).toMatchObject({ completeness: 'provisional' });
    expect(view.findings.map(item => item.kind)).not.toContain('no_marks_expected_day');
  });
});

describe('acknowledging findings', () => {
  it('keeps a warning\'s acknowledgement across a recomputation and voids it when the marks change', async () => {
    const w = await resultsWorld();
    // Tuesday with half an hour of break, recorded while the day is still provisional.
    w.clock.set(sp('2026-11-11', '10:00'));
    await officeDay(w, TUESDAY, '08:00', '17:00', '12:30');
    await settle(w);
    expect(await storedRow(w, TUESDAY)).toMatchObject({ revision: 1, completeness: 'provisional' });
    const short = await findingOn(w, TUESDAY, 'short_break');
    expect(short).toMatchObject({ severity: 'warning', acknowledgeable: true });
    await acknowledge(w, TUESDAY, short, 'Combinado com a equipe');
    expect((await teamAttention(w.managerSession.ctx, {})).flatMap(row => row.findings.map(item => item.kind))).not.toContain('short_break');

    // The day settles: a new revision, the same marks, the acknowledgement holds.
    w.clock.set(sp('2026-11-14', '12:00'));
    await punchAt(w, sp('2026-11-13', '08:00'));
    await settle(w);
    expect(await storedRow(w, TUESDAY)).toMatchObject({ revision: 2, completeness: 'settled' });
    expect((await findingOn(w, TUESDAY, 'short_break')).acknowledged).toBe(true);
    expect((await acksOf(w))[0]!.voidedAt).toBeNull();

    // Two more marks on Tuesday: what was acknowledged is no longer what is there.
    await punchAt(w, sp(TUESDAY, '17:10'), sp(TUESDAY, '17:20'));
    await settle(w);
    expect((await acksOf(w))[0]!.voidedAt).not.toBeNull();
    expect((await findingOn(w, TUESDAY, 'short_break')).acknowledged).toBe(false);
    // What is owed stays owed: forty minutes of break taken, twenty suppressed.
    expect((await storedRow(w, TUESDAY))!.content.quantities.break_suppressed).toBe(1200);
  });

  it('refuses a finding that blocks closing, one that changed, and a worker who is not the manager', async () => {
    const w = await resultsWorld();
    await punchAt(w, sp(MONDAY, '08:00'), sp(MONDAY, '12:00'), sp(MONDAY, '13:00'));
    await settle(w);
    const odd = await findingOn(w, MONDAY, 'odd_marks');
    expect(odd.acknowledgeable).toBe(false);
    await expect(acknowledge(w, MONDAY, odd)).rejects.toMatchObject({ code: 'domain_rule_violated', i18nKey: 'huvela.worktime.results.errors.finding_not_acknowledgeable', params: { kind: 'odd_marks' } });
    await expect(acknowledge(w, MONDAY, { ...odd, fingerprint: 'other' })).rejects.toMatchObject({ code: 'domain_rule_violated', i18nKey: 'huvela.worktime.results.errors.finding_changed' });
    await expect(acknowledgeFindings(w.reportSession.ctx, { lens: 'team', relationshipId: w.report.relationshipId, items: [{ date: day(MONDAY), ...odd }] }))
      .rejects.toMatchObject({ code: 'no_permission' });
    await expect(acknowledgeFindings(w.managerSession.ctx, { lens: 'team', relationshipId: w.manager.relationshipId, items: [{ date: day(MONDAY), ...odd }] }))
      .rejects.toMatchObject({ code: 'no_access' });
    expect((await auditEventsOf(w.t)).map(event => event.action)).not.toContain('worktime.findings.acknowledged');
  });
});

describe('the lenses', () => {
  it('shows the worker their own days and attention, the manager the board, and the specialist the exceptions', async () => {
    const w = await resultsWorld();
    await punchAt(w, sp(MONDAY, '08:00'), sp(MONDAY, '12:00'), sp(MONDAY, '13:00'));
    await settle(w);

    const mine = await myDay(w.reportSession.ctx, { date: day(MONDAY) });
    expect(mine).toMatchObject({ relationshipId: w.report.relationshipId, fresh: 'computed' });
    expect(mine.findings.every(item => !item.acknowledgeable)).toBe(true);
    expect((await myAttention(w.reportSession.ctx, {})).map(row => row.date)).toContain(MONDAY);
    expect((await exceptions(w.t.ctx, { legalEntityId: w.legalEntityId })).map(row => [row.relationshipId, row.date])).toContainEqual([w.report.relationshipId, MONDAY]);
    // The manager is nobody's report: their own day is not on the board, and the report sees no board.
    await expect(reportDay(w.reportSession.ctx, { relationshipId: w.manager.relationshipId, date: day(MONDAY) })).rejects.toMatchObject({ code: 'not_found', i18nKey: 'huvela.worktime.results.errors.relationship_not_found' });
    expect(await teamBoard(w.reportSession.ctx, {})).toEqual({ date: '2026-11-14', managesAnyone: false, rows: [] });

    w.clock.set(sp('2026-11-17', '10:00'));
    await punchAt(w, sp('2026-11-17', '08:04'));
    const board = await teamBoard(w.managerSession.ctx, {});
    expect(board).toMatchObject({ date: '2026-11-17', managesAnyone: true });
    expect(board.rows).toEqual([expect.objectContaining({ relationshipId: w.report.relationshipId, presence: 'in', lastMarkAt: sp('2026-11-17', '08:04'), expectedKind: 'work' })]);
    expect(board.rows[0]!.attention).toBeGreaterThan(0);
  });

  it('gives the provisional statement of a calendar month, to the worker and to the manager only', async () => {
    const w = await resultsWorld();
    await officeDay(w, MONDAY);
    await officeDay(w, TUESDAY, '08:00', '19:00');
    await settle(w);
    const statement = await myStatement(w.reportSession.ctx, { month: '2026-11' });
    expect(statement).toMatchObject({ relationshipId: w.report.relationshipId, month: '2026-11', from: '2026-11-01', to: '2026-11-30', provisional: true });
    expect(statement.days.map(item => item.date)).toContain(TUESDAY);
    expect(statement.days.at(-1)!.date).toBe('2026-11-14');
    expect(statement.totals).toMatchObject({ overtime_band_1: 2 * 3600 });
    expect(await reportStatement(w.managerSession.ctx, { relationshipId: w.report.relationshipId, month: '2026-11' })).toMatchObject({ relationshipId: w.report.relationshipId });
    await expect(reportStatement(w.reportSession.ctx, { relationshipId: w.manager.relationshipId, month: '2026-11' })).rejects.toMatchObject({ code: 'not_found' });
    await expect(myStatement(w.reportSession.ctx, { month: '2026-13' })).rejects.toMatchObject({ code: 'invalid_input', i18nKey: 'huvela.worktime.results.errors.month_format' });
    await expect(exceptions(w.t.ctx, { from: day('2026-01-01'), to: day('2026-11-14') })).rejects.toMatchObject({ code: 'invalid_input', i18nKey: 'huvela.worktime.results.errors.range_too_long' });
  });
});

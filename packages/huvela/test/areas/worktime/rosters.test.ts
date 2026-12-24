/**
 * The `rosters` group of `worktime` through the area's entry point: a draft changes nothing a
 * worker sees; publishing creates an immutable version that is the top layer of the Expected Day,
 * dirties the days it touched and notifies each affected worker; a relationship in two published
 * rosters for one date is refused; a late change warns; blocks and hard blocks; the reason-free
 * constraint port; the manager's reach; the worker's own roster and their Crew's; typed errors and
 * audit events.
 */
import { and, eq } from 'drizzle-orm';
import { afterEach, describe, expect, it } from 'vitest';
import {
  type DraftShiftInput, type RosterConstraint, dayResult, expectedDay, myRoster, previewPublication, publishRoster, registerAbsenceSource,
  registerRosterConstraintSource, roster, rosterVersions, rosters, saveRoster,
} from '../../../server/areas/worktime';
import { worktimeDirtyMark } from '../../../server/areas/worktime/results/schema';
import { worktimePlannedShift, worktimeRosterVersion } from '../../../server/areas/worktime/rosters/schema';
import { notification } from '../../../server/kernel/notifications/schema';
import type { Id } from '../../../server/kernel/ids';
import { Instant, type LocalDate } from '../../../server/kernel/time';
import { expectAuditEvent, expectImmutable } from '../../support';
import { type RostersWorld, dates, day, rostersWorld } from './rosters-world';

const undo: (() => void)[] = [];
afterEach(() => {
  while (undo.length > 0) undo.pop()!();
});

/** Monday 16 to Sunday 29 November 2026: the two weeks after the test clock. */
const FROM = '2026-11-16';
const TO = '2026-11-29';

const work = (w: RostersWorld, member: { relationshipId: Id }, date: LocalDate, templateId = w.dayTemplate): DraftShiftInput => ({ relationshipId: member.relationshipId, date, kind: 'work', templateId });
const rest = (member: { relationshipId: Id }, date: LocalDate): DraftShiftInput => ({ relationshipId: member.relationshipId, date, kind: 'rest' });

/** Monday to Friday on the day template, the weekend off, for each member, over the range. */
function weeks(w: RostersWorld, members: readonly { relationshipId: Id }[], from = FROM, days = 14): DraftShiftInput[] {
  return members.flatMap(member => dates(from, days).map((date, index) => (index % 7 < 5 ? work(w, member, date) : rest(member, date))));
}

async function create(w: RostersWorld, shifts: readonly DraftShiftInput[], range: { from?: string; to?: string } = {}, as = w.t) {
  return saveRoster(as.ctx, { establishmentId: w.establishmentId, name: 'Turma A — novembro', crewIds: [w.crewId], from: day(range.from ?? FROM), to: day(range.to ?? TO), shifts });
}

async function update(w: RostersWorld, rosterId: Id, version: number, shifts: readonly DraftShiftInput[], range: { from?: string; to?: string } = {}, as = w.t) {
  return saveRoster(as.ctx, { rosterId, establishmentId: w.establishmentId, name: 'Turma A — novembro', crewIds: [w.crewId], from: day(range.from ?? FROM), to: day(range.to ?? TO), shifts }, { expectedVersion: version });
}

const publish = (w: RostersWorld, rosterId: Id, version: number, overrideReason: string | null = null, as = w.t) =>
  publishRoster(as.ctx, { rosterId, overrideReason }, { expectedVersion: version });

describe('a draft and its publication', () => {
  it('changes nothing a worker sees until it is published, then is the top layer of the Expected Day', async () => {
    const w = await rostersWorld();
    const created = await expectAuditEvent(w.t, { action: 'worktime.roster.created' }, () => create(w, weeks(w, [w.rostered, w.patterned])));
    expect(await expectedDay(w.t.ctx, { relationshipId: w.rostered.relationshipId, date: day('2026-11-17') })).toMatchObject({ state: 'unknown', reason: 'roster_unpublished' });

    const published = await expectAuditEvent(w.t, { action: 'worktime.roster.published' }, () => publish(w, created.id, created.version));
    expect(published).toMatchObject({ number: 1 });
    expect(published.changes).toHaveLength(28);
    expect(published.changes.every(change => change.change === 'added' && !change.late)).toBe(true);

    const tuesday = await expectedDay(w.t.ctx, { relationshipId: w.rostered.relationshipId, date: day('2026-11-17') });
    expect(tuesday).toMatchObject({ state: 'known', kind: 'work', contractualSeconds: 8 * 3600, pins: { rosterVersionId: published.versionId } });
    expect(tuesday!.segments[0]!.from).toBe(Instant.parse('2026-11-17T06:00:00-03:00'));
    // A rest day of the roster overrides the pattern too.
    expect(await expectedDay(w.t.ctx, { relationshipId: w.patterned.relationshipId, date: day('2026-11-21') })).toMatchObject({ kind: 'rest', pins: { rosterVersionId: published.versionId } });

    const rows = await w.t.db.select().from(worktimePlannedShift).where(eq(worktimePlannedShift.rosterVersionId, published.versionId));
    expect(rows).toHaveLength(28);
    await expectImmutable(w.t, worktimePlannedShift);
    await expectImmutable(w.t, worktimeRosterVersion);

    const notices = await w.t.db.select().from(notification).where(and(eq(notification.organizationId, w.t.organization.id), eq(notification.type, 'worktime.roster_published')));
    expect(notices).toHaveLength(2);
    expect(notices[0]!.params).toMatchObject({ fromOn: '2026-11-16', toOn: '2026-11-29', lateDays: 0 });
  });

  it('dirties the days a publication touched that are not in the future', async () => {
    const w = await rostersWorld();
    const created = await create(w, weeks(w, [w.rostered], '2026-11-09', 7), { from: '2026-11-09', to: '2026-11-15' });
    await publish(w, created.id, created.version);
    const marks = await w.t.db.select().from(worktimeDirtyMark).where(eq(worktimeDirtyMark.relationshipId, w.rostered.relationshipId));
    expect(marks).toEqual([expect.objectContaining({ causes: ['roster'], dateTo: '2026-11-15' })]);
  });

  it('refuses a publication that changes nothing, and a stale version', async () => {
    const w = await rostersWorld();
    const created = await create(w, weeks(w, [w.rostered]));
    await publish(w, created.id, created.version);
    await expect(publish(w, created.id, created.version + 1)).rejects.toMatchObject({ code: 'domain_rule_violated', details: { rule: 'nothing_to_publish' } });
    await expect(publish(w, created.id, created.version)).rejects.toMatchObject({ code: 'version_conflict' });
    await expect(update(w, created.id, created.version, [])).rejects.toMatchObject({ code: 'version_conflict' });
  });

  it('keeps the history of versions with their changes', async () => {
    const w = await rostersWorld();
    const created = await create(w, weeks(w, [w.rostered]));
    await publish(w, created.id, created.version);
    const changed = weeks(w, [w.rostered]).map(shift => (shift.date === day('2026-11-27') ? rest(w.rostered, shift.date) : shift));
    const saved = await update(w, created.id, created.version + 1, changed);
    await publish(w, created.id, saved.version);
    const versions = await rosterVersions(w.t.ctx, { rosterId: created.id });
    expect(versions.map(version => version.number)).toEqual([2, 1]);
    expect(versions[0]!.changes).toEqual([{ relationshipId: w.rostered.relationshipId, date: '2026-11-27', change: 'changed', late: false }]);
  });
});

describe('the core checks', () => {
  it('refuses a relationship in two published rosters for the same date', async () => {
    const w = await rostersWorld();
    const first = await create(w, weeks(w, [w.rostered]));
    await publish(w, first.id, first.version);
    const second = await create(w, [work(w, w.rostered, day('2026-11-20'), w.nightTemplate)], { from: '2026-11-20', to: '2026-11-22' });
    const preview = await previewPublication(w.t.ctx, { rosterId: second.id });
    expect(preview).toMatchObject({ blocked: true, number: 1 });
    expect(preview.findings).toContainEqual(expect.objectContaining({ code: 'relationship_in_another_roster', severity: 'block', date: '2026-11-20', params: { roster: 'Turma A — novembro' } }));
    await expect(publish(w, second.id, second.version)).rejects.toMatchObject({ code: 'domain_rule_violated', details: { rule: 'roster_blocked' } });
  });

  it('warns about a change inside the notice window, on the publication and on the day', async () => {
    const w = await rostersWorld();
    const range = { from: '2026-11-09', to: '2026-11-22' };
    const created = await create(w, weeks(w, [w.rostered], range.from), range);
    await publish(w, created.id, created.version);
    const changed = weeks(w, [w.rostered], range.from).map(shift => (shift.date === day('2026-11-11') ? work(w, w.rostered, shift.date, w.nightTemplate) : shift));
    const saved = await update(w, created.id, created.version + 1, changed, range);
    const result = await publish(w, created.id, saved.version);
    expect(result.changes).toEqual([{ relationshipId: w.rostered.relationshipId, date: '2026-11-11', change: 'changed', late: true }]);
    expect(result.findings).toContainEqual(expect.objectContaining({ code: 'late_roster_change', severity: 'warn', date: '2026-11-11' }));
    // The night of the 11th ends at 06:00 on the 12th, when the day shift starts: no rest between them.
    expect(result.findings).toContainEqual(expect.objectContaining({ code: 'rest_between_shifts_short', severity: 'warn', date: '2026-11-12', params: { restSeconds: 0, minSeconds: 11 * 3600 } }));
    const view = await dayResult(w.t.ctx, { relationshipId: w.rostered.relationshipId, date: day('2026-11-11') });
    expect(view.findings).toContainEqual(expect.objectContaining({ kind: 'late_roster_change', severity: 'warning' }));
    expect(view.expected?.pins.rosterVersionId).toBe(result.versionId);
  });

  it('blocks overlapping shifts, and a hard block passes only with a reason', async () => {
    const w = await rostersWorld();
    const overlap = await create(w, [
      { relationshipId: w.rostered.relationshipId, date: day('2026-11-16'), kind: 'work', segments: [{ kind: 'work', from: '22:00', to: '06:00', toNextDay: true }] },
      { relationshipId: w.rostered.relationshipId, date: day('2026-11-17'), kind: 'work', segments: [{ kind: 'work', from: '05:00', to: '13:00' }] },
    ]);
    await expect(publish(w, overlap.id, overlap.version)).rejects.toMatchObject({ details: { rule: 'roster_blocked', findings: [expect.objectContaining({ code: 'overlapping_shifts' })] } });

    // A reason-free constraint: a minor beyond the standard day is a hard block.
    const constraint = (limit: RosterConstraint['limit']): RosterConstraint => ({ relationshipId: w.patterned.relationshipId, limit, from: day('2026-11-01'), to: null, maxDailySeconds: null });
    undo.push(registerRosterConstraintSource({ id: 'test.constraints', async constraints() {
      return [constraint('minor'), constraint('standby')];
    } }));
    const long = await create(w, [
      { relationshipId: w.patterned.relationshipId, date: day('2026-11-16'), kind: 'work', segments: [{ kind: 'work', from: '06:00', to: '15:00' }] },
      { relationshipId: w.patterned.relationshipId, date: day('2026-11-18'), kind: 'standby', segments: [{ kind: 'standby', from: '19:00', to: '07:00', toNextDay: true, location: 'remote' }] },
    ]);
    // The grid gives ad-hoc segments back in the shape a save takes, so a screen can send the draft again.
    const grid = await roster(w.t.ctx, { rosterId: long.id });
    const standby = grid.rows.find(row => row.relationshipId === w.patterned.relationshipId)!.draft.find(cell => cell.kind === 'standby');
    expect(standby?.segments).toEqual([{ kind: 'standby', from: '19:00:00', fromNextDay: false, to: '07:00:00', toNextDay: true, location: 'remote' }]);
    await expect(publish(w, long.id, long.version)).rejects.toMatchObject({ details: { rule: 'roster_needs_override' } });
    const published = await publish(w, long.id, long.version, 'Força maior: parada da linha 2');
    expect(published.findings).toEqual(expect.arrayContaining([
      expect.objectContaining({ code: 'minor_overtime', severity: 'block', overridable: true }),
      expect.objectContaining({ code: 'restriction_conflict', severity: 'warn', params: { limit: 'standby' } }),
    ]));
    const [version] = await w.t.db.select().from(worktimeRosterVersion).where(eq(worktimeRosterVersion.id, published.versionId));
    expect(version!.overrideReason).toBe('Força maior: parada da linha 2');
    // A standby shift is the top layer too: a standby window, no contractual time.
    expect(await expectedDay(w.t.ctx, { relationshipId: w.patterned.relationshipId, date: day('2026-11-18') })).toMatchObject({ contractualSeconds: 0, segments: [expect.objectContaining({ kind: 'standby' })] });
  });

  it('warns about a shift on a day time off settled as away', async () => {
    const w = await rostersWorld();
    undo.push(registerAbsenceSource({ id: 'test.absences', async excused(_ctx, input) {
      return { state: 'known', intervals: input.relationshipIds.map(relationshipId => ({
        relationshipId, date: day('2026-11-17'), wholeDay: true, from: null, to: null, paid: true, countsAsWorked: false, reasonClass: 'vacation', sourceRef: 'test', provisional: false,
      })) };
    } }));
    const created = await create(w, weeks(w, [w.rostered]));
    const preview = await previewPublication(w.t.ctx, { rosterId: created.id });
    expect(preview.findings.filter(item => item.code === 'approved_absence')).toEqual([expect.objectContaining({ severity: 'warn', date: '2026-11-17', params: {} })]);
  });
});

describe('typed refusals of a draft', () => {
  it('refuses a shift for someone outside the Crews, outside the range, or with a template that does not exist', async () => {
    const w = await rostersWorld();
    await expect(create(w, [work(w, w.manager, day('2026-11-17'))])).rejects.toMatchObject({ code: 'invalid_input', details: { rule: 'not_crew_member' } });
    await expect(create(w, [work(w, w.rostered, day('2026-12-01'))])).rejects.toMatchObject({ code: 'invalid_input', details: { rule: 'shift_outside_range' } });
    await expect(create(w, [work(w, w.rostered, day('2026-11-17'), '00000000-0000-4000-8000-000000000009' as Id)])).rejects.toMatchObject({ details: { rule: 'template_not_found' } });
    await expect(create(w, [rest(w.rostered, day('2026-11-17')), rest(w.rostered, day('2026-11-17'))])).rejects.toMatchObject({ details: { rule: 'shift_twice' } });
    await expect(create(w, [], { from: '2026-11-01', to: '2027-01-31' })).rejects.toMatchObject({ details: { rule: 'range_too_long' } });
    await expect(create(w, [{ relationshipId: w.rostered.relationshipId, date: day('2026-11-17'), kind: 'standby', templateId: w.dayTemplate }])).rejects.toMatchObject({ details: { rule: 'standby_needs_segments' } });
  });
});

describe('who plans', () => {
  it('lets a manager plan current reports only, and shows the others as a count', async () => {
    const w = await rostersWorld();
    const created = await create(w, weeks(w, [w.rostered, w.patterned]), {}, w.managerSession);
    const view = await roster(w.managerSession.ctx, { rosterId: created.id });
    expect(view.rows.map(row => row.relationshipId).sort()).toEqual([w.rostered.relationshipId, w.patterned.relationshipId].sort());
    expect(view.hiddenMembers).toBe(1);
    expect(view.rows[0]!.draft).toHaveLength(14);
    expect(view.unpublished).toBe(true);
    await expect(update(w, created.id, created.version, [...weeks(w, [w.rostered, w.patterned]), work(w, w.outsider, day('2026-11-17'))], {}, w.managerSession))
      .rejects.toMatchObject({ code: 'no_access' });
    expect((await rosters(w.managerSession.ctx, {})).map(item => item.id)).toEqual([created.id]);
    const preview = await previewPublication(w.managerSession.ctx, { rosterId: created.id });
    expect(new Set(preview.changes.map(change => change.relationshipId))).toEqual(new Set([w.rostered.relationshipId, w.patterned.relationshipId]));
    await publish(w, created.id, created.version, null, w.managerSession);
    // The specialist's Grant reaches the third member too.
    expect((await roster(w.t.ctx, { rosterId: created.id })).rows).toHaveLength(3);
  });
});

describe('the worker\'s roster', () => {
  it('shows the worker their days and their Crew\'s published roster, with "unavailable" and no reason', async () => {
    const w = await rostersWorld();
    undo.push(registerAbsenceSource({ id: 'test.absences', async excused(_ctx, input) {
      const intervals = input.relationshipIds.filter(id => id === w.patterned.relationshipId).map(relationshipId => ({
        relationshipId, date: day('2026-11-19'), wholeDay: true, from: null, to: null, paid: true, countsAsWorked: false, reasonClass: 'sick_leave', sourceRef: 'test', provisional: false,
      }));
      return { state: 'known', intervals };
    } }));
    const created = await create(w, weeks(w, [w.rostered, w.patterned]).filter(shift => !(shift.relationshipId === w.patterned.relationshipId && shift.date === day('2026-11-19'))));
    await publish(w, created.id, created.version);
    const mine = await myRoster(w.rosteredSession.ctx, { from: day(FROM), to: day('2026-11-22') });
    expect(mine.relationships).toHaveLength(1);
    const [relationship] = mine.relationships;
    // Friday 20 November is a national holiday (the template's treatment is `off`).
    expect(relationship!.days.map(item => [item.date, item.kind, item.fromRoster])).toEqual(dates(FROM, 7).map((date, index) => [date, index === 4 ? 'holiday' : index < 5 ? 'work' : 'rest', true]));
    const crew = relationship!.crew!;
    expect(crew.name).toBe('Turma A');
    const colleague = crew.rows.find(row => row.relationshipId === w.patterned.relationshipId)!;
    expect(colleague.cells.find(cell => cell.date === '2026-11-19')).toEqual({ date: '2026-11-19', code: null, kind: null, unavailable: true });
    expect(colleague.cells.find(cell => cell.date === '2026-11-18')).toMatchObject({ code: expect.stringMatching(/^dia_/), kind: 'work', unavailable: false });
    expect(JSON.stringify(crew)).not.toContain('sick_leave');
  });
});

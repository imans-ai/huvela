/**
 * The roster grid's pure logic (`app/areas/worktime/rosters/grid.ts`): painting changes the local
 * draft of member dates only, "copy last week" fills a row, the keyboard picks brushes and moves,
 * findings land on their cells, and the publish diff reads before and after per member.
 */
import { describe, expect, it } from 'vitest';
import {
  cellCode, cellKey, copyPreviousWeek, diffMembers, draftOf, findingParams, findingsByCell, hotkeyBrush, moveFocus, paint, rowKey, sameDraft, shiftDate, shiftsOf,
  weeksOf, worstSeverity,
} from '../../app/areas/worktime/rosters/grid';
import type { RosterCell, RosterFinding, RosterMemberRow, RosterTemplate } from '../../app/areas/worktime/rosters/types';

const templates: RosterTemplate[] = [
  { id: 'tpl-day', code: 'D', name: 'Dia', startSecond: 21_600, endSecond: 54_000, contractualSeconds: 28_800 },
  { id: 'tpl-night', code: 'N', name: 'Noite', startSecond: 79_200, endSecond: 108_000, contractualSeconds: 25_200 },
];

const cell = (date: string, kind: RosterCell['kind'], templateId: string | null = null): RosterCell => ({
  date, kind, templateId, code: templateId === 'tpl-day' ? 'D' : null, label: null, startSecond: null, endSecond: null, segments: null,
});

const week1 = ['2026-11-16', '2026-11-17', '2026-11-18', '2026-11-19', '2026-11-20', '2026-11-21', '2026-11-22'];
const week2 = week1.map(date => shiftDate(date, 7));

const row = (overrides: Partial<RosterMemberRow> = {}): RosterMemberRow => ({
  relationshipId: 'rel-ana',
  personId: 'per-ana',
  name: 'Ana Ribeiro',
  crewIds: ['crew-a'],
  memberDates: [...week1, ...week2],
  draft: [cell('2026-11-16', 'work', 'tpl-day'), cell('2026-11-17', 'rest')],
  published: [cell('2026-11-16', 'rest')],
  ...overrides,
});

describe('the draft', () => {
  it('paints a brush over member dates only and leaves the saved draft as it was', () => {
    const saved = draftOf([row({ memberDates: week1.slice(0, 3) })]);
    const members = new Map([['rel-ana', new Set(week1.slice(0, 3))]]);
    const painted = paint(saved, week1.slice(1, 5).map(date => ({ relationshipId: 'rel-ana', date })), { kind: 'work', templateId: 'tpl-night' }, members);
    expect(shiftsOf(painted).map(shift => [shift.date, shift.kind, shift.templateId])).toEqual([
      ['2026-11-16', 'work', 'tpl-day'],
      ['2026-11-17', 'work', 'tpl-night'],
      ['2026-11-18', 'work', 'tpl-night'],
    ]);
    expect(saved.get(cellKey('rel-ana', '2026-11-17'))?.kind).toBe('rest');
    expect(sameDraft(saved, painted)).toBe(false);
    expect(sameDraft(saved, draftOf([row({ memberDates: week1.slice(0, 3) })]))).toBe(true);
  });

  it('paints standby with its night segments, rest without any, and clears', () => {
    const members = new Map([['rel-ana', new Set(week1)]]);
    const target = [{ relationshipId: 'rel-ana', date: '2026-11-18' }];
    const standby = paint(new Map(), target, { kind: 'standby' }, members).get(cellKey('rel-ana', '2026-11-18'));
    expect(standby).toMatchObject({ kind: 'standby', templateId: null, segments: [{ kind: 'standby', from: '19:00', to: '07:00', toNextDay: true, location: 'remote' }] });
    const cleared = paint(draftOf([row()]), [{ relationshipId: 'rel-ana', date: '2026-11-16' }], { kind: 'clear' }, members);
    expect(cleared.has(cellKey('rel-ana', '2026-11-16'))).toBe(false);
  });

  it('gives ad-hoc segments back and drops them from a templated shift', () => {
    const adHoc = { ...cell('2026-11-18', 'standby'), segments: [{ kind: 'standby' as const, from: '19:00:00', to: '07:00:00', toNextDay: true, location: 'remote' as const }] };
    const draft = draftOf([row({ draft: [adHoc, { ...cell('2026-11-16', 'work', 'tpl-day'), segments: [{ kind: 'work', from: '06:00', to: '14:00' }] }] })]);
    expect(draft.get(cellKey('rel-ana', '2026-11-18'))?.segments).toEqual(adHoc.segments);
    expect(draft.get(cellKey('rel-ana', '2026-11-16'))?.segments).toBeNull();
  });

  it('copies the previous week into a row, clearing dates that had nothing', () => {
    const saved = draftOf([row()]);
    const copied = copyPreviousWeek(saved, 'rel-ana', week2, new Set([...week1, ...week2]));
    expect(copied.get(cellKey('rel-ana', '2026-11-23'))).toMatchObject({ date: '2026-11-23', kind: 'work', templateId: 'tpl-day' });
    expect(copied.get(cellKey('rel-ana', '2026-11-24'))).toMatchObject({ date: '2026-11-24', kind: 'rest' });
    expect(copied.has(cellKey('rel-ana', '2026-11-25'))).toBe(false);
    expect(weeksOf([...week1, ...week2, '2026-11-30'])).toEqual([week1, week2, ['2026-11-30']]);
  });
});

describe('the keyboard', () => {
  it('picks a template by number, rest and standby by letter, and clears with Delete', () => {
    expect(hotkeyBrush('2', templates)).toEqual({ kind: 'work', templateId: 'tpl-night' });
    expect(hotkeyBrush('3', templates)).toBeNull();
    expect(hotkeyBrush('R', templates)).toEqual({ kind: 'rest' });
    expect(hotkeyBrush('s', templates)).toEqual({ kind: 'standby' });
    expect(hotkeyBrush('Delete', templates)).toEqual({ kind: 'clear' });
    expect(hotkeyBrush('x', templates)).toBeNull();
  });

  it('moves with the arrows inside the grid', () => {
    const size = { rows: 2, cols: 7 };
    expect(moveFocus({ row: 0, col: 0 }, 'ArrowUp', size)).toEqual({ row: 0, col: 0 });
    expect(moveFocus({ row: 0, col: 0 }, 'ArrowDown', size)).toEqual({ row: 1, col: 0 });
    expect(moveFocus({ row: 1, col: 6 }, 'ArrowRight', size)).toEqual({ row: 1, col: 6 });
    expect(moveFocus({ row: 1, col: 3 }, 'Home', size)).toEqual({ row: 1, col: 0 });
    expect(moveFocus({ row: 1, col: 3 }, 'End', size)).toEqual({ row: 1, col: 6 });
    expect(moveFocus({ row: 1, col: 3 }, 'Enter', size)).toBeNull();
  });
});

describe('findings and the diff', () => {
  const finding = (code: string, severity: RosterFinding['severity'], date: string | null): RosterFinding => ({ code, severity, overridable: false, relationshipId: 'rel-ana', date, params: {} });

  it('files findings by cell and by row, and names the worst', () => {
    const map = findingsByCell([finding('rest_between_shifts_short', 'warn', '2026-11-17'), finding('overlapping_shifts', 'block', '2026-11-17'), finding('weekly_hours_over', 'warn', null)]);
    expect(worstSeverity(map.get(cellKey('rel-ana', '2026-11-17')))).toBe('block');
    expect(map.get(rowKey('rel-ana'))).toHaveLength(1);
    expect(worstSeverity(undefined)).toBeNull();
    expect(findingParams({ restSeconds: 2400, minSeconds: 39_600, limit: 'night_work' }, seconds => `${seconds / 3600} h`)).toEqual({ restSeconds: `${2400 / 3600} h`, minSeconds: '11 h', limit: 'night_work' });
  });

  it('reads each change before and after, per member', () => {
    const words = { rest: 'Folga', standby: 'Sobreaviso', work: 'Trabalho' };
    const text = (value: RosterCell | null) => cellCode(value, templates, words);
    const members = diffMembers([row(), row({ relationshipId: 'rel-bia', name: 'Bia' })], [
      { relationshipId: 'rel-ana', date: '2026-11-17', change: 'added', late: true },
      { relationshipId: 'rel-ana', date: '2026-11-16', change: 'changed', late: false },
    ], text);
    expect(members).toEqual([{
      relationshipId: 'rel-ana',
      name: 'Ana Ribeiro',
      lines: [
        { date: '2026-11-16', change: 'changed', late: false, before: 'Folga', after: 'Dia' },
        { date: '2026-11-17', change: 'added', late: true, before: null, after: 'Folga' },
      ],
    }]);
  });
});

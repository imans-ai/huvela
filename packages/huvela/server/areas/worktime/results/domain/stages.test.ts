/**
 * The core stages of the calculation: effective marks, attribution to Operational Days, pairing
 * without inventing a pair, intervals with pre-assigned breaks, the comparison with the Expected
 * Day, and the day window a picture covers.
 */
import { describe, expect, it } from 'vitest';
import type { Id } from '../../../../kernel/ids';
import { Instant, LocalDate, TimeZone } from '../../../../kernel/time';
import type { ExpectedDay, ExpectedSegment } from '../../arrangements/domain/expected';
import { attribute, compare, dayWindow, effectiveMarks, exceptionMarks, intervals, pair } from './stages';
import type { Mark } from './types';

const ZONE = TimeZone.parse('America/Sao_Paulo');
const at = (text: string) => Instant.parse(`${text}:00-03:00`);
const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}` as Id;

function expected(date: string, segments: readonly [ExpectedSegment['kind'], string, string, boolean?][], overrides: Partial<ExpectedDay> = {}): ExpectedDay {
  const list = segments.map(([kind, from, to, preAssigned]): ExpectedSegment => ({
    kind, from: at(from), to: at(to), paid: kind === 'work', recording: kind === 'break' ? (preAssigned ? 'pre_assigned' : 'punched') : null, location: null,
  }));
  const work = list.filter(item => item.kind === 'work');
  return {
    relationshipId: id(1),
    date: LocalDate.parse(date),
    state: 'known',
    reason: null,
    kind: 'work',
    controlMode: 'punch',
    zone: ZONE,
    segments: list,
    floatingBreaks: [],
    punchWindow: work.length > 0 ? { from: Instant.fromEpochMilliseconds(Instant.toEpochMilliseconds(work[0]!.from) - 7_200_000), to: Instant.fromEpochMilliseconds(Instant.toEpochMilliseconds(work.at(-1)!.to) + 7_200_000) } : null,
    coreWindow: null,
    contractualSeconds: 8 * 3600,
    excused: [],
    excusedSeconds: 0,
    remainingSeconds: 8 * 3600,
    holiday: null,
    holidayWorkExpected: false,
    flexible: false,
    provenance: [],
    pins: { arrangementRowId: null, scheduleVersionId: null, templateVersionId: null, rosterVersionId: null, calendarVersions: [], absenceRefs: [] },
    ...overrides,
  };
}

const mark = (n: number, time: string, direction: Mark['direction'] = null): Mark => ({
  id: id(n), at: at(time), source: 'original', journalId: id(n), recorderId: id(99), direction, dayHint: null, annotations: [],
});

describe('effective marks', () => {
  it('leaves out disregarded punches, applies pair hints and adds included marks', () => {
    const punches = [1, 2, 3].map(n => ({ journalId: id(n), recorderId: id(99), at: at(`2026-11-10T${String(7 + n).padStart(2, '0')}:00`), direction: null, annotations: [] }));
    const marks = effectiveMarks(punches, {
      declared: [],
      justified: [],
      pending: [],
      disregarded: new Set([id(2)]),
      hints: [{ journalId: id(3), direction: 'out', dayHint: null, treatmentId: id(50) }],
      included: [{ id: 'included-1', at: at('2026-11-10T07:30'), direction: 'in', dayHint: null, treatmentId: id(51) }],
    });
    expect(marks.map(item => [item.id, item.source, item.direction])).toEqual([
      ['included-1', 'included', 'in'],
      [id(1), 'original', null],
      [id(3), 'original', 'out'],
    ]);
  });
});

describe('attribution and pairing', () => {
  it('keeps a night shift on the day it started and never invents a pair', () => {
    const night = expected('2026-11-10', [['work', '2026-11-10T22:00', '2026-11-11T05:20']]);
    const next = expected('2026-11-11', [['work', '2026-11-11T22:00', '2026-11-12T05:20']]);
    const days = new Map([[night.date, night], [next.date, next]]);
    const byDay = attribute([mark(1, '2026-11-10T21:58'), mark(2, '2026-11-11T05:22'), mark(3, '2026-11-11T21:59')], days);
    expect(byDay.get(night.date)!.map(item => item.id)).toEqual([id(1), id(2)]);
    expect(byDay.get(next.date)!.map(item => item.id)).toEqual([id(3)]);
    const { pairs, orphans } = pair(byDay.get(next.date)!);
    expect(pairs).toEqual([]);
    expect(orphans.map(item => item.id)).toEqual([id(3)]);
  });

  it('uses a declared direction as a hint: an exit with nothing open is an orphan', () => {
    const { pairs, orphans } = pair([mark(1, '2026-11-10T08:00', 'out'), mark(2, '2026-11-10T09:00'), mark(3, '2026-11-10T12:00')]);
    expect(orphans.map(item => item.id)).toEqual([id(1)]);
    expect(pairs.map(item => [item.entry.id, item.exit.id])).toEqual([[id(2), id(3)]]);
  });
});

describe('intervals and the comparison', () => {
  const office = expected('2026-11-10', [['work', '2026-11-10T08:00', '2026-11-10T12:00'], ['break', '2026-11-10T12:00', '2026-11-10T13:00'], ['work', '2026-11-10T13:00', '2026-11-10T17:00']]);

  it('gives breaks from the gaps, late entry, early leave and work during the break', () => {
    const { pairs } = pair([mark(1, '2026-11-10T08:10'), mark(2, '2026-11-10T12:00'), mark(3, '2026-11-10T12:30'), mark(4, '2026-11-10T16:40')]);
    const stage = intervals(office, pairs, []);
    expect(stage.breaks).toEqual([{ from: at('2026-11-10T12:00'), to: at('2026-11-10T12:30'), source: 'punched' }]);
    const comparison = compare(office, stage.worked);
    expect(comparison).toMatchObject({ lateSeconds: 600, earlyLeaveSeconds: 1200, unplannedSeconds: 1800, workedSeconds: 3 * 3600 + 50 * 60 + 4 * 3600 + 10 * 60 });
  });

  it('carves a pre-assigned break out of worked time and derives its marks', () => {
    const night = expected('2026-11-10', [['work', '2026-11-10T22:00', '2026-11-11T01:00'], ['break', '2026-11-11T01:00', '2026-11-11T02:00', true], ['work', '2026-11-11T02:00', '2026-11-11T05:20']]);
    const { pairs } = pair([mark(1, '2026-11-10T22:00'), mark(2, '2026-11-11T05:20')]);
    const stage = intervals(night, pairs, []);
    expect(stage.breaks).toEqual([{ from: at('2026-11-11T01:00'), to: at('2026-11-11T02:00'), source: 'pre_assigned' }]);
    expect(stage.derived.map(item => [item.source, item.direction])).toEqual([['pre_assigned', 'out'], ['pre_assigned', 'in']]);
    expect(stage.worked).toHaveLength(2);
  });

  it('derives the schedule\'s marks for a day in exception mode, and nothing for a punch day', () => {
    expect(exceptionMarks({ ...office, controlMode: 'exception' }).map(item => item.source)).toEqual(['exception', 'exception', 'exception', 'exception']);
    expect(exceptionMarks(office)).toEqual([]);
  });

  it('counts nothing unplanned on a rest day: that has its own finding', () => {
    const rest = expected('2026-11-15', [], { kind: 'rest', contractualSeconds: 0, remainingSeconds: 0 });
    expect(compare(rest, [{ from: at('2026-11-15T08:00'), to: at('2026-11-15T12:00') }])).toMatchObject({ unplannedSeconds: 0, workedSeconds: 4 * 3600 });
  });
});

describe('the day window', () => {
  it('covers the civil day and widens to a night shift ending the next morning', () => {
    const night = expected('2026-11-10', [['work', '2026-11-10T22:00', '2026-11-11T05:20']]);
    expect(dayWindow(night, [])).toEqual({ from: at('2026-11-10T00:00'), to: at('2026-11-11T05:20') });
    expect(dayWindow(expected('2026-11-10', []), [])).toEqual({ from: at('2026-11-10T00:00'), to: at('2026-11-11T00:00') });
  });
});

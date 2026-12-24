/**
 * The pure logic of the vacation screens (`app/areas/time-off/programming/logic.ts`): the board as
 * lanes (each lot a dashed bar to its use-by date with its "must start by" marker, programmed
 * periods solid and striped past the deadline, other absences without a reason), the lots a
 * period can be placed on, and the checks worst first.
 */
import { describe, expect, it } from 'vitest';
import { boardLanes, checkText, dayAfter, daysOf, endFor, placeableLots, sortIssues } from '../../app/areas/time-off/programming/logic';
import type { BoardRow, LotRow, ProgrammingIssue } from '../../app/areas/time-off/programming/types';

const lot = (input: Partial<LotRow> & Pick<LotRow, 'id' | 'sequence'>): LotRow => ({
  regimeCode: 'br.clt_vacation',
  earnFrom: '2025-03-04',
  earnTo: '2026-03-03',
  availableFrom: '2026-03-04',
  useBy: '2027-03-03',
  state: 'vested',
  stateReason: null,
  earned: 30,
  taken: 0,
  scheduled: 0,
  sold: 0,
  reserved: 0,
  available: 30,
  risk: { bucket: null, latestStart: null, latestNotice: null, overdueSince: null, nextAlertOn: null },
  cashOut: null,
  basis: [],
  ...input,
});

const words = {
  person: (row: BoardRow) => row.personName ?? '?',
  lot: (item: LotRow) => `lot ${item.sequence}`,
  lotDetails: () => [],
  period: (period: BoardRow['periods'][number]) => `${period.days} days`,
  late: (days: number) => `${days} late`,
  away: 'away',
  mustStart: (item: LotRow) => `start ${item.sequence}`,
};

describe('the board as lanes', () => {
  it('draws lots to the day after their use-by date, periods and absences, and the must-start marker', () => {
    const row: BoardRow = {
      relationshipId: 'r1',
      personId: 'p1',
      personName: 'Aline Moraes',
      legalEntityId: 'e1',
      lots: [
        lot({ id: 'l1', sequence: 1, useBy: '2026-03-03', risk: { bucket: 'overdue', latestStart: '2026-02-02', latestNotice: '2026-01-03', overdueSince: '2026-03-04', nextAlertOn: null } }),
        lot({ id: 'l2', sequence: 2, state: 'closed', available: 0 }),
      ],
      periods: [{ sequence: 1, startsOn: '2027-01-11', endsOn: '2027-02-09', days: 30, lateDays: 3, payBy: '2027-01-09', absenceId: null, programmingId: 'g1', state: 'confirmed', lotId: 'l1' }],
      otherAbsences: [{ from: '2026-12-01', to: '2026-12-02' }],
    };
    const [lane] = boardLanes([row], words);
    expect(lane?.label).toBe('Aline Moraes');
    expect(lane?.segments).toEqual([
      expect.objectContaining({ id: 'lot:l1', from: '2025-03-04', to: '2026-03-04', tone: 'error', pattern: 'dashed', label: 'lot 1' }),
      expect.objectContaining({ id: 'period:g1:1', from: '2027-01-11', to: '2027-02-10', tone: 'success', pattern: 'striped', details: ['3 late'], href: '/huvela/time-off/vacation/g1' }),
      expect.objectContaining({ id: 'away:r1:0', from: '2026-12-01', to: '2026-12-03', tone: 'neutral', label: 'away' }),
    ]);
    expect(lane?.markers).toEqual([{ id: 'start:l1', on: '2026-02-02', label: 'start 1' }]);
  });
});

describe('the helpers', () => {
  it('pluralizes short notice by days given, not by the legal minimum', () => {
    expect(checkText('br.clt_vacation', { code: 'short_notice', level: 'exception', periodIndex: null, reference: 'CLT', params: { given: 1, required: 30 } }, (key, params, count) => `${key}:${params.required}:${count}`))
      .toBe('huvela.pack.br.time_off.vacation.checks.short_notice:30:1');
  });
  it('count days, find the last day and the day after', () => {
    expect(daysOf('2027-01-11', '2027-02-09')).toBe(30);
    expect(endFor('2027-01-11', 14)).toBe('2027-01-24');
    expect(dayAfter('2026-12-31')).toBe('2027-01-01');
  });

  it('places periods on vested lots with free days, the earliest deadline first', () => {
    const lots = [lot({ id: 'b', sequence: 2, useBy: '2027-03-03' }), lot({ id: 'a', sequence: 1, useBy: '2026-03-03' }), lot({ id: 'c', sequence: 3, state: 'accruing' }), lot({ id: 'd', sequence: 4, available: 0 })];
    expect(placeableLots(lots).map(item => item.id)).toEqual(['a', 'b']);
  });

  it('orders checks worst first, then by period', () => {
    const issue = (code: string, level: ProgrammingIssue['level'], periodIndex: number | null): ProgrammingIssue => ({ code, level, periodIndex, params: {}, reference: '' });
    expect(sortIssues([issue('w', 'warning', null), issue('e2', 'error', 1), issue('x', 'exception', 0), issue('e1', 'error', 0)]).map(item => item.code)).toEqual(['e1', 'e2', 'x', 'w']);
  });
});

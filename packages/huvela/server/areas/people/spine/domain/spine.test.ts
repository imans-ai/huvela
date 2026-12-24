import { describe, expect, it } from 'vitest';
import { LocalDate } from '../../../../kernel/time';
import {
  type AssignmentValue, type Dated, type SpineFacts, type TermsValue, type WorkSettingValue, ancestorsOf, buildAllocations, buildSpine, closedThroughOn, endingOf,
  separationClassOf, separationOfModality, withAncestry,
} from './spine';

const day = (text: string) => LocalDate.parse(text);
const row = <V>(from: string, to: string | null, value: V): Dated<V> => ({ from: day(from), to: to === null ? null : day(to), value });
const UNKNOWN = { countsAsHeadcount: true, tracksTime: true };

const terms = (fte: string, extra: Partial<TermsValue> = {}): TermsValue => ({
  workerCategory: 'employee', contractType: 'indefinite', fullTimeEquivalent: fte, countsAsHeadcount: true, tracksTime: true, ...extra,
});
const setting = (establishmentId: string): WorkSettingValue => ({ establishmentId, workLocationId: null, arrangement: 'on_site' });
const assignment = (unitId: string, jobId = 'job-1'): AssignmentValue => ({ unitId, jobId, functionJobId: null, positionId: null });

/** A relationship hired on 2024-01-02 into unit u1, Establishment e1, full time. */
const hired: SpineFacts = {
  status: [row('2024-01-02', null, 'active')],
  terms: [row('2024-01-02', null, terms('1'))],
  workSetting: [row('2024-01-02', null, setting('e1'))],
  assignment: [row('2024-01-02', null, assignment('u1'))],
  allocation: [row('2024-01-02', null, [{ costCentreId: 'cc1', share: '1' }])],
};

const spans = (facts: SpineFacts) => buildSpine(facts, UNKNOWN).map(interval => [interval.from, interval.to, interval.unitId, interval.establishmentId, interval.fullTimeEquivalent]);

describe('the spine of one relationship', () => {
  it('is one open interval for a hire nothing changed since', () => {
    expect(spans(hired)).toEqual([['2024-01-02', null, 'u1', 'e1', '1']]);
  });

  it('is cut at every Movement that changes a coordinate it carries', () => {
    const moved: SpineFacts = {
      ...hired,
      assignment: [row('2024-01-02', '2025-03-01', assignment('u1')), row('2025-03-01', null, assignment('u2'))],
      terms: [row('2024-01-02', '2025-07-01', terms('1')), row('2025-07-01', null, terms('0.5'))],
    };
    expect(spans(moved)).toEqual([
      ['2024-01-02', '2025-03-01', 'u1', 'e1', '1'],
      ['2025-03-01', '2025-07-01', 'u2', 'e1', '1'],
      ['2025-07-01', null, 'u2', 'e1', '0.5'],
    ]);
  });

  it('is not cut by a Movement that changes nothing it carries, nor by a Correction to the same value', () => {
    const corrected: SpineFacts = {
      ...hired,
      // A pay change wrote a new contract-terms row with the same coordinates.
      terms: [row('2024-01-02', '2025-01-01', terms('1')), row('2025-01-01', null, terms('1'))],
      assignment: [row('2024-01-02', '2024-06-01', assignment('u1')), row('2024-06-01', null, assignment('u1'))],
    };
    expect(spans(corrected)).toEqual([['2024-01-02', null, 'u1', 'e1', '1']]);
  });

  it('follows a Correction of a past interval: only the believed rows count', () => {
    const corrected: SpineFacts = {
      ...hired,
      workSetting: [row('2024-01-02', '2024-05-01', setting('e1')), row('2024-05-01', '2024-09-01', setting('e2')), row('2024-09-01', null, setting('e1'))],
    };
    expect(spans(corrected)).toEqual([
      ['2024-01-02', '2024-05-01', 'u1', 'e1', '1'],
      ['2024-05-01', '2024-09-01', 'u1', 'e2', '1'],
      ['2024-09-01', null, 'u1', 'e1', '1'],
    ]);
  });

  it('ends on the last day worked, has no interval while ended, and starts again on a reinstatement', () => {
    const ended: SpineFacts = { ...hired, status: [row('2024-01-02', '2025-01-01', 'active'), row('2025-01-01', null, 'ended')] };
    expect(spans(ended)).toEqual([['2024-01-02', '2025-01-01', 'u1', 'e1', '1']]);
    const reinstated: SpineFacts = { ...hired, status: [row('2024-01-02', '2025-01-01', 'active'), row('2025-01-01', '2025-02-01', 'ended'), row('2025-02-01', null, 'active')] };
    expect(spans(reinstated)).toEqual([['2024-01-02', '2025-01-01', 'u1', 'e1', '1'], ['2025-02-01', null, 'u1', 'e1', '1']]);
  });

  it('gives unknown coordinates before an Opening State cutover, never a guess', () => {
    const imported: SpineFacts = {
      status: [row('2015-06-01', null, 'active')],
      terms: [row('2026-10-01', null, terms('1', { countsAsHeadcount: false }))],
      workSetting: [row('2026-10-01', null, setting('e1'))],
      assignment: [row('2026-10-01', null, assignment('u1'))],
      allocation: [],
    };
    const [before, after] = buildSpine(imported, UNKNOWN);
    expect(before).toMatchObject({ from: '2015-06-01', to: '2026-10-01', unitId: null, establishmentId: null, workerCategory: null, fullTimeEquivalent: null, countsAsHeadcount: true });
    expect(after).toMatchObject({ from: '2026-10-01', to: null, unitId: 'u1', countsAsHeadcount: false });
  });

  it('carries the Cost Allocation by interval, only on active days', () => {
    const split: SpineFacts = {
      ...hired,
      status: [row('2024-01-02', '2025-07-01', 'active'), row('2025-07-01', null, 'ended')],
      allocation: [row('2024-01-02', '2025-01-01', [{ costCentreId: 'cc1', share: '1' }]), row('2025-01-01', null, [{ costCentreId: 'cc1', share: '0.6' }, { costCentreId: 'cc2', share: '0.4' }])],
    };
    expect(buildAllocations(split).map(item => [item.from, item.to, item.costCentreId, item.share])).toEqual([
      ['2024-01-02', '2025-01-01', 'cc1', '1'],
      ['2025-01-01', '2025-07-01', 'cc1', '0.6'],
      ['2025-01-01', '2025-07-01', 'cc2', '0.4'],
    ]);
  });
});

describe('the Separation Class', () => {
  it('takes the pack\'s class of the official motive first', () => {
    expect(separationClassOf({ packClass: 'retirement', modality: 'resignation', initiator: 'worker' })).toBe('retirement');
  });

  it('falls back to the Modality', () => {
    expect(separationClassOf({ packClass: null, modality: 'resignation', initiator: null })).toBe('voluntary');
    expect(separationClassOf({ packClass: null, modality: 'dismissal', initiator: null })).toBe('involuntary');
    expect(separationClassOf({ packClass: null, modality: 'dismissal_for_cause', initiator: null })).toBe('involuntary');
    expect(separationClassOf({ packClass: null, modality: 'mutual_agreement', initiator: null })).toBe('mutual');
    expect(separationClassOf({ packClass: null, modality: 'end_of_term', initiator: null })).toBe('end_of_term');
    expect(separationClassOf({ packClass: null, modality: 'engagement_end', initiator: null })).toBe('end_of_term');
    expect(separationClassOf({ packClass: null, modality: 'death', initiator: null })).toBe('death');
    expect(separationOfModality('early_term_break', 'hr')).toBe('involuntary');
    expect(separationOfModality('early_term_break', 'worker')).toBe('voluntary');
  });

  it('is unknown with neither a motive the pack maps nor a Modality (an import)', () => {
    expect(separationClassOf({ packClass: null, modality: null, initiator: null })).toBe('unknown');
    expect(separationClassOf({ packClass: null, modality: 'early_term_break', initiator: null })).toBe('unknown');
  });
});

describe('chains', () => {
  it('a group transfer, a succession and a conversion are not exits', () => {
    for (const kind of ['group_transfer', 'succession', 'conversion']) {
      expect(endingOf({ lastDay: day('2025-06-30'), successorKinds: [kind], separationClass: 'other' }), kind).toEqual({ lastDay: '2025-06-30', chained: true, separationClass: null });
    }
  });

  it('a rehire follows an exit, which keeps its class', () => {
    expect(endingOf({ lastDay: day('2025-06-30'), successorKinds: ['rehire'], separationClass: 'voluntary' })).toEqual({ lastDay: '2025-06-30', chained: false, separationClass: 'voluntary' });
    expect(endingOf({ lastDay: day('2025-06-30'), successorKinds: [], separationClass: null })).toMatchObject({ chained: false, separationClass: 'unknown' });
    expect(endingOf({ lastDay: null, successorKinds: [], separationClass: null })).toBeNull();
  });
});

describe('unit ancestry', () => {
  const tree = (on: string, parents: [string, string | null][]) => ({ on: day(on), parents: new Map(parents) });

  it('lists the root first and the unit last', () => {
    expect(ancestorsOf(new Map([['u3', 'u2'], ['u2', 'u1'], ['u1', null]]), 'u3')).toEqual(['u1', 'u2', 'u3']);
    expect(ancestorsOf(new Map(), 'u9')).toEqual(['u9']);
  });

  it('cuts an interval where its unit moves to another parent, and only there', () => {
    const trees = [
      tree('2024-01-01', [['root', null], ['a', 'root'], ['b', 'root'], ['u', 'a']]),
      tree('2024-06-01', [['root', null], ['a', 'root'], ['b', 'root'], ['u', 'a'], ['x', 'b']]),
      tree('2025-01-01', [['root', null], ['a', 'root'], ['b', 'root'], ['u', 'b']]),
    ];
    const rows = withAncestry([{ from: day('2024-02-01'), to: null, unitId: 'u' }, { from: day('2024-02-01'), to: day('2024-03-31'), unitId: null }], trees);
    expect(rows.map(item => [item.from, item.to, item.units])).toEqual([
      ['2024-02-01', '2024-12-31', ['root', 'a', 'u']],
      ['2025-01-01', null, ['root', 'b', 'u']],
      ['2024-02-01', '2024-03-31', []],
    ]);
  });
});

describe('closure', () => {
  it('is the previous month end once the grace period has passed', () => {
    expect(closedThroughOn(day('2026-11-14'), 5)).toBe('2026-10-31');
    expect(closedThroughOn(day('2026-11-06'), 5)).toBe('2026-10-31');
    expect(closedThroughOn(day('2026-11-05'), 5)).toBe('2026-09-30');
    expect(closedThroughOn(day('2026-01-03'), 5)).toBe('2025-11-30');
  });
});

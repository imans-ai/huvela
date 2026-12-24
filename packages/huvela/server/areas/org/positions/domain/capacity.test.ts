import { describe, expect, it } from 'vitest';
import type { Id } from '../../../../kernel/ids';
import { LocalDate } from '../../../../kernel/time';
import {
  type Holding, acceptsHolder, capacityExcess, capacityText, fteText, fteUnits, holdingExcess, holdingsFrom, limitOn, mismatchedFields, occupancyOn, usedOn,
} from './capacity';

const day = (text: string) => LocalDate.parse(text);
const ana = 'a0000000-0000-4000-8000-000000000001' as Id;
const bruno = 'a0000000-0000-4000-8000-000000000002' as Id;
const carla = 'a0000000-0000-4000-8000-000000000003' as Id;
const unit = 'b0000000-0000-4000-8000-000000000001' as Id;
const otherUnit = 'b0000000-0000-4000-8000-000000000002' as Id;
const job = 'c0000000-0000-4000-8000-000000000001' as Id;

const holding = (relationshipId: Id, from: string, until: string | null, fte = '1'): Holding =>
  ({ relationshipId, from: day(from), until: until === null ? null : day(until), fte });

describe('full-time equivalents', () => {
  it('are exact decimals of at most four places, never floating point', () => {
    expect(fteUnits('1')).toBe(10000);
    expect(fteUnits('0.5')).toBe(5000);
    expect(fteUnits('0,25')).toBe(2500);
    expect(fteUnits(0.75)).toBe(7500);
    expect(fteUnits('1.23456')).toBeNull();
    expect(fteUnits('-1')).toBeNull();
    expect(fteUnits('abc')).toBeNull();
    expect(fteText(15000)).toBe('1.5');
    expect(fteText(10000)).toBe('1');
    expect(capacityText('2.50')).toBe('2.5');
    expect(capacityText('0')).toBeNull();
  });
});

describe('capacity with several holders', () => {
  it('fits while the holders\' full-time equivalents stay within it', () => {
    const holdings = [holding(ana, '2026-01-01', null, '0.5'), holding(bruno, '2026-01-01', null, '0.5')];
    expect(capacityExcess({ holdings, capacity: '1', overlapUntil: null, interval: { from: day('2026-01-01'), until: null } })).toBeNull();
    expect(usedOn(holdings, day('2026-06-01'))).toEqual({ holders: 2, used: 10000 });
  });

  it('names the first day a third holder would exceed it', () => {
    const holdings = [holding(ana, '2026-01-01', null, '0.5'), holding(bruno, '2026-01-01', null, '0.5')];
    const excess = holdingExcess({ holdings, proposed: holding(carla, '2026-03-01', null, '0.5'), capacity: '1', overlapUntil: null });
    expect(excess).toEqual({ on: '2026-03-01', used: '1.5', limit: '1' });
  });

  it('lets a new holder start the day the previous one leaves', () => {
    const holdings = [holding(ana, '2026-01-01', '2026-03-01')];
    expect(holdingExcess({ holdings, proposed: holding(bruno, '2026-03-01', null), capacity: '1', overlapUntil: null })).toBeNull();
  });

  it('does not count the proposed holder\'s own holding twice', () => {
    const holdings = [holding(ana, '2026-01-01', null)];
    expect(holdingExcess({ holdings, proposed: holding(ana, '2026-04-01', null), capacity: '1', overlapUntil: null })).toBeNull();
  });
});

describe('a handover overlap', () => {
  it('allows twice the capacity until the overlap date, inclusive, and the capacity after it', () => {
    expect(limitOn('1', day('2026-03-15'), day('2026-03-15'))).toBe(20000);
    expect(limitOn('1', day('2026-03-15'), day('2026-03-16'))).toBe(10000);
    expect(limitOn('1', null, day('2026-03-01'))).toBe(10000);
  });

  it('lets the next holder start before the leaving one goes, until the overlap date', () => {
    const holdings = [holding(ana, '2026-01-01', '2026-03-16')];
    expect(holdingExcess({ holdings, proposed: holding(bruno, '2026-03-01', null), capacity: '1', overlapUntil: day('2026-03-15') })).toBeNull();
  });

  it('refuses an overlap that lasts past the overlap date, naming the day after it', () => {
    const holdings = [holding(ana, '2026-01-01', '2026-04-01')];
    const excess = holdingExcess({ holdings, proposed: holding(bruno, '2026-03-01', null), capacity: '1', overlapUntil: day('2026-03-15') });
    expect(excess).toEqual({ on: '2026-03-16', used: '2', limit: '1' });
  });
});

describe('"filled" is derived', () => {
  it('from the holdings on a date: vacant, partly filled or filled', () => {
    const holdings = [holding(ana, '2026-01-01', '2026-06-01', '0.5'), holding(bruno, '2026-03-01', null, '0.5')];
    expect(occupancyOn(holdings, '1', day('2025-12-31'))).toBe('vacant');
    expect(occupancyOn(holdings, '1', day('2026-02-01'))).toBe('partly_filled');
    expect(occupancyOn(holdings, '1', day('2026-04-01'))).toBe('filled');
    expect(occupancyOn(holdings, '1', day('2026-07-01'))).toBe('partly_filled');
    expect(occupancyOn([], '1', day('2026-07-01'))).toBe('vacant');
  });

  it('reads the holdings that still reach a day, which stop a Position from closing', () => {
    const holdings = [holding(ana, '2026-01-01', '2026-06-01'), holding(bruno, '2026-03-01', null)];
    expect(holdingsFrom(holdings, day('2026-06-01')).map(item => item.relationshipId)).toEqual([bruno]);
    expect(holdingsFrom(holdings, day('2026-05-31'))).toHaveLength(2);
  });
});

describe('an Assignment mirrors its Position', () => {
  it('when its unit and Job equal the Position\'s, or it leaves them to the Position', () => {
    expect(mismatchedFields({ unitId: unit, jobId: job }, { unitId: unit, jobId: job })).toEqual([]);
    expect(mismatchedFields({ unitId: null, jobId: null }, { unitId: unit, jobId: job })).toEqual([]);
    expect(mismatchedFields({ unitId: otherUnit, jobId: job }, { unitId: unit, jobId: job })).toEqual(['unitId']);
  });

  it('takes a new holder only while open; a holder stays through frozen', () => {
    expect(acceptsHolder('open', false)).toBe(true);
    expect(acceptsHolder('frozen', false)).toBe(false);
    expect(acceptsHolder('frozen', true)).toBe(true);
    expect(acceptsHolder('planned', false)).toBe(false);
    expect(acceptsHolder('closed', true)).toBe(false);
  });
});

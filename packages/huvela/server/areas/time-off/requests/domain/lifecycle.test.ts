import { describe, expect, it } from 'vitest';
import { LocalDate } from '../../../../kernel/time';
import { cancellableOn, may, outcomeApplies, phaseOf } from './lifecycle';

const d = (text: string) => LocalDate.parse(text);
const periods = [{ startsOn: d('2026-12-01'), endsOn: d('2026-12-05') }, { startsOn: d('2026-12-10'), endsOn: d('2026-12-11') }];

describe('the request lifecycle', () => {
  it('allows each action only in its states', () => {
    expect(may('edit', 'draft')).toBe(true);
    expect(may('edit', 'pending')).toBe(false);
    expect(may('submit', 'returned')).toBe(true);
    expect(may('withdraw', 'approved')).toBe(false);
    expect(may('cancel', 'approved')).toBe(true);
    expect(may('cancel', 'rejected')).toBe(false);
  });

  it('derives scheduled, in progress and taken from the periods', () => {
    expect(phaseOf(periods, d('2026-11-30'))).toBe('scheduled');
    expect(phaseOf(periods, d('2026-12-07'))).toBe('in_progress');
    expect(phaseOf(periods, d('2026-12-12'))).toBe('taken');
    expect(phaseOf([], d('2026-12-12'))).toBeNull();
  });

  it('lets the requester cancel only before anything started', () => {
    expect(cancellableOn(periods, d('2026-11-30'))).toBe(true);
    expect(cancellableOn(periods, d('2026-12-01'))).toBe(false);
  });

  it('applies an outcome only to the pending revision it decided', () => {
    expect(outcomeApplies('pending', 2, '2')).toBe(true);
    expect(outcomeApplies('pending', 2, '1')).toBe(false);
    expect(outcomeApplies('withdrawn', 2, '2')).toBe(false);
  });
});

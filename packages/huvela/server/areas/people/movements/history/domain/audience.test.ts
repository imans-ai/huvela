import { describe, expect, it } from 'vitest';
import { type HistoryMovementInput, contributionVisible, movementEntries, reaches } from './audience';

const movement = (input: Partial<HistoryMovementInput> & { id: string }): HistoryMovementInput => ({
  relationshipId: 'r1',
  type: 'job_change',
  state: 'applied',
  reasonCode: 'internal_promotion_code',
  reasonClass: 'promotion',
  effectiveDate: '2026-01-01',
  correctsMovementId: null,
  appliedAt: '2026-01-01T10:00:00Z',
  groups: [{ code: 'assignment', dataClass: 'employment', value: { jobId: 'j1' } }],
  ...input,
});

const story: HistoryMovementInput[] = [
  movement({ id: 'hire', type: 'hire', reasonCode: null, reasonClass: null, effectiveDate: '2024-01-02' }),
  movement({ id: 'promotion' }),
  movement({ id: 'correction', correctsMovementId: 'promotion', appliedAt: '2026-02-01T10:00:00Z', groups: [{ code: 'assignment', dataClass: 'employment', value: { jobId: 'j2' } }] }),
  movement({ id: 'pay', type: 'pay_change', reasonCode: 'merit', reasonClass: 'merit', effectiveDate: '2026-03-01', groups: [{ code: 'base_pay', dataClass: 'compensation', value: { amount: '5000' } }] }),
  movement({ id: 'cancelled', state: 'cancelled', effectiveDate: '2027-01-01' }),
  movement({ id: 'exit', type: 'termination', reasonCode: 'dismissal', reasonClass: 'dismissal_without_cause', effectiveDate: '2026-06-30', groups: [{ code: 'status', dataClass: 'employment', value: { status: 'ended' } }] }),
];

const employment = () => new Set(['employment', 'directory']);
const everything = () => new Set(['employment', 'directory', 'compensation']);

describe('history filtering for each audience', () => {
  it('shows the person their own story with reason classes and no reason codes', () => {
    const shown = movementEntries(story, { audience: 'self', includeAll: false, classes: employment });
    expect(shown.map(entry => entry.id)).toEqual(['exit', 'pay', 'promotion', 'hire']);
    expect(shown.every(entry => entry.reasonCode === null)).toBe(true);
    expect(shown.find(entry => entry.id === 'exit')?.reasonClass).toBe('dismissal_without_cause');
  });

  it('shows the line manager no amounts without compensation and no exit reasons', () => {
    const shown = movementEntries(story, { audience: 'manager', includeAll: false, classes: employment });
    expect(shown.find(entry => entry.id === 'pay')?.groups).toEqual([{ code: 'base_pay', value: null, hidden: true }]);
    expect(shown.find(entry => entry.id === 'exit')?.reasonClass).toBeNull();
    expect(shown.every(entry => entry.reasonCode === null)).toBe(true);
    const granted = movementEntries(story, { audience: 'manager', includeAll: false, classes: everything });
    expect(granted.find(entry => entry.id === 'pay')?.groups).toEqual([{ code: 'base_pay', value: { amount: '5000' }, hidden: false }]);
  });

  it('shows the corrected outcome by default and, with the toggle, Corrections and cancelled Movements to HR', () => {
    const shown = movementEntries(story, { audience: 'hr', includeAll: false, classes: everything });
    expect(shown.find(entry => entry.id === 'promotion')).toMatchObject({ corrected: true, reasonCode: 'internal_promotion_code', groups: [{ value: { jobId: 'j2' } }] });
    expect(shown.map(entry => entry.id)).not.toContain('correction');
    expect(shown.map(entry => entry.id)).not.toContain('cancelled');
    const all = movementEntries(story, { audience: 'hr', includeAll: true, classes: everything });
    expect(all.find(entry => entry.id === 'promotion')).toMatchObject({ corrected: true, groups: [{ value: { jobId: 'j1' } }] });
    expect(all.find(entry => entry.id === 'correction')).toMatchObject({ correction: true, correctsMovementId: 'promotion' });
    expect(all.find(entry => entry.id === 'cancelled')).toMatchObject({ state: 'cancelled' });
    // The toggle is HR's only.
    expect(movementEntries(story, { audience: 'manager', includeAll: true, classes: everything }).map(entry => entry.id)).not.toContain('cancelled');
  });

  it('shows nothing to a viewer without employment, and contributions only from their floor', () => {
    expect(movementEntries(story, { audience: 'hr', includeAll: true, classes: () => new Set(['directory']) })).toEqual([]);
    expect(reaches('hr', 'self') && reaches('self', 'manager')).toBe(true);
    expect(reaches('manager', 'self')).toBe(false);
    const entry = { floor: 'self' as const, dataClass: 'employment' };
    expect(contributionVisible(entry, 'self', employment())).toBe(true);
    expect(contributionVisible(entry, 'manager', employment())).toBe(false);
    expect(contributionVisible({ ...entry, dataClass: 'compensation' }, 'hr', employment())).toBe(false);
  });
});

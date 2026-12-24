/**
 * The Collective Adjustment screens' pure helpers (`app/areas/pay/adjustments/types.ts`): the
 * lifecycle as stages, the before-and-after groups of a row, the row filter, the badge colours and
 * the revision form's schema.
 */
import { describe, expect, it } from 'vitest';
import { type AdjustmentRow, explanationKey, lifecycleStages, reasonKey, reviseSchema, rowColor, rowGroups, rowsIn, stateColor } from '../../app/areas/pay/adjustments/types';

const row = (over: Partial<AdjustmentRow>): AdjustmentRow => ({
  id: 'r', relationshipId: 'rel', personId: 'p', displayName: 'Ana', state: 'resolved', reason: null, oldAmount: '3000.00', plannedAmount: '3150.00', proposedAmount: '3150.00',
  explanation: [], offsets: [], segments: [], note: null, currency: 'BRL', payUnit: 'monthly', leaver: false, endedOn: null, revised: false, warnings: [], movementId: null,
  closedPeriods: 0, hidden: [], ...over,
});

describe('the lifecycle', () => {
  it('marks the stages before the current one done and the later ones waiting; an applied adjustment is done throughout', () => {
    expect(lifecycleStages('previewed').map(stage => stage.state)).toEqual(['done', 'current', 'waiting', 'waiting']);
    expect(lifecycleStages('applied').map(stage => stage.state)).toEqual(['done', 'done', 'done', 'done']);
    expect(lifecycleStages('withdrawn').map(stage => stage.state)).toEqual(['done', 'skipped', 'skipped', 'skipped']);
  });
});

describe('a row', () => {
  const labels = { dataBase: 'On the data-base', interval: (from: string) => `From ${from}`, amount: 'Monthly' };

  it('shows the data-base and every later interval as before and after', () => {
    const groups = rowGroups(row({ segments: [{ from: '2026-07-01', oldAmount: '3300.00', newAmount: '3450.00' }] }), labels, amount => `R$ ${amount}`);
    expect(groups).toEqual([
      { key: 'data_base', label: 'On the data-base', rows: [{ label: 'Monthly', before: 'R$ 3000.00', after: 'R$ 3150.00' }] },
      { key: '2026-07-01', label: 'From 2026-07-01', rows: [{ label: 'Monthly', before: 'R$ 3300.00', after: 'R$ 3450.00' }] },
    ]);
  });

  it('leaves a hidden amount as nothing, never zero', () => {
    const [group] = rowGroups(row({ oldAmount: undefined, proposedAmount: undefined, hidden: ['oldAmount', 'proposedAmount'] }), labels, amount => amount);
    expect(group!.rows[0]).toEqual({ label: 'Monthly', before: null, after: null });
  });

  it('filters by state, and names its copy keys and colours', () => {
    const rows = [row({ id: 'a' }), row({ id: 'b', state: 'needs_review' }), row({ id: 'c', state: 'excluded' })];
    expect(rowsIn(rows, 'needs_review').map(item => item.id)).toEqual(['b']);
    expect(rowsIn(rows, null)).toHaveLength(3);
    expect(explanationKey({ key: 'rate', params: {} })).toBe('huvela.pay.adjustments.explanation.rate');
    expect(reasonKey('stale')).toBe('huvela.pay.adjustments.reasons.stale');
    expect([rowColor('resolved'), rowColor('needs_review'), stateColor('pending'), stateColor('applied')]).toEqual(['success', 'warning', 'warning', 'success']);
  });

  it('asks every revision for a note', () => {
    expect(reviseSchema.safeParse({ state: 'excluded', proposedAmount: '', note: ' ' }).success).toBe(false);
    expect(reviseSchema.safeParse({ state: 'resolved', proposedAmount: '3150.00', note: 'Conforme a cláusula.' }).success).toBe(true);
  });
});

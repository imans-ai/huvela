/**
 * The pure rules of the Positions screens: the fill bar, the outline pattern of a state, the
 * grouping under units, what changed between versions, and the form state turned into route input.
 */
import { describe, expect, it } from 'vitest';
import {
  fillPercent, groupByUnit, occupancyColor, positionChanges, positionFormState, positionInput, positionSchema, stateOutline,
} from '../../app/areas/org/positions/model';

const value = {
  title: 'Analista', unitId: 'unit-a', jobId: 'job-a', establishmentId: 'place-a', capacity: '1', state: 'open' as const, overlapUntil: null,
};

describe('a seat card', () => {
  it('fills its bar with the holders\' full-time equivalents against the capacity, never past full', () => {
    expect(fillPercent({ used: '0', capacity: '1' })).toBe(0);
    expect(fillPercent({ used: '0.5', capacity: '2' })).toBe(25);
    expect(fillPercent({ used: '2', capacity: '1' })).toBe(100);
    expect(fillPercent({ used: '1', capacity: '0' })).toBe(0);
  });

  it('draws each state with its own outline, so the state never rests on colour alone', () => {
    expect(new Set(['planned', 'open', 'frozen', 'closed'].map(state => stateOutline(state as 'open'))).size).toBe(4);
    expect(occupancyColor('vacant')).toBe('neutral');
  });

  it('groups Positions under their unit, units by name', () => {
    const groups = groupByUnit([
      { id: '1', unitId: 'b', unitName: 'Vendas' },
      { id: '2', unitId: 'a', unitName: 'Produção' },
      { id: '3', unitId: 'b', unitName: 'Vendas' },
    ]);
    expect(groups.map(group => [group.unitName, group.positions.map(item => item.id)])).toEqual([['Produção', ['2']], ['Vendas', ['1', '3']]]);
  });
});

describe('the Position form', () => {
  it('names what a version changed', () => {
    expect(positionChanges(null, value)).toEqual([]);
    expect(positionChanges(value, { ...value, jobId: 'job-b', capacity: '2' })).toEqual(['job', 'capacity']);
  });

  it('sends the capacity as a decimal with a dot and leaves an empty overlap out', () => {
    const state = { ...positionFormState(null, { on: '2026-11-14' }), number: ' P-1 ', title: 'Analista', unitId: 'unit-a', jobId: 'job-a', establishmentId: 'place-a', capacity: '0,5' };
    expect(positionSchema.safeParse(state).success).toBe(true);
    expect(positionInput(state)).toMatchObject({ number: 'P-1', capacity: '0.5', overlapUntil: null, validFrom: '2026-11-14', kind: 'change' });
  });

  it('asks a correction for a reason and an overlap on or after the date', () => {
    const state = { ...positionFormState(null, { on: '2026-11-14' }), number: 'P-1', title: 'Analista', unitId: 'unit-a', jobId: 'job-a', establishmentId: 'place-a' };
    expect(positionSchema.safeParse({ ...state, kind: 'correction' }).success).toBe(false);
    expect(positionSchema.safeParse({ ...state, overlapUntil: '2026-11-01' }).success).toBe(false);
    expect(positionSchema.safeParse({ ...state, capacity: '0' }).success).toBe(false);
  });
});

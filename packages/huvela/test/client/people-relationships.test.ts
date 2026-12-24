/**
 * The pure helpers of the `relationships/core` client group: which relationship the Employment tab
 * shows first, the state a badge shows, copy that follows the kind, and the list cells.
 */
import { describe, expect, it } from 'vitest';
import { type EmploymentRelationship, cellsOf, defaultRelationship, displayState, headcountOf, kindWord, monthLabel } from '../../app/areas/people/relationships/core/types';

function relationship(id: string, recordState: 'draft' | 'confirmed' | 'cancelled', state: 'pre_hire' | 'active' | 'ended' | 'cancelled'): EmploymentRelationship {
  return {
    id,
    legalEntity: { id: 'le', name: 'Taruvel', country: 'BR' },
    workEmail: null,
    workPhone: null,
    version: 1,
    employment: {
      kind: 'employee', recordState, state, stateFrom: null, stateTo: null, registrationNumber: null, start: '2026-01-01', end: null, cancelReason: null, noShowUntil: null, category: null,
      traits: { onPayroll: true, countsAsHeadcount: true, tracksTime: true, accruesLeave: true, mayManage: true, performance: true, disciplinary: true },
      contractTerms: null, contractHistory: [], draft: null, pack: 'generic', recordsOnly: true,
    },
  };
}

describe('the Employment tab helpers', () => {
  it('shows an active relationship first, then a pre-hire, a draft, an ended one', () => {
    expect(defaultRelationship([relationship('ended', 'confirmed', 'ended'), relationship('draft', 'draft', 'pre_hire'), relationship('active', 'confirmed', 'active')])?.id).toBe('active');
    expect(defaultRelationship([relationship('ended', 'confirmed', 'ended'), relationship('draft', 'draft', 'pre_hire')])?.id).toBe('draft');
    expect(defaultRelationship([])).toBeNull();
  });

  it('shows a draft as not confirmed whatever its date', () => {
    expect(displayState({ recordState: 'draft', state: 'pre_hire' })).toBe('draft');
    expect(displayState({ recordState: 'confirmed', state: 'pre_hire' })).toBe('pre_hire');
  });

  it('never says hire or registration number of a non-employee kind', () => {
    expect(kindWord('employee', 'start')).toBe('huvela.people.relationships_core.words.start.employee');
    expect(kindWord('contractor', 'number')).toBe('huvela.people.relationships_core.words.number.engagement');
    expect(kindWord('external_worker', 'start')).toBe('huvela.people.relationships_core.words.start.engagement');
  });

  it('reads list cells from whatever the column sent', () => {
    expect(cellsOf(null)).toEqual([]);
    expect(cellsOf([{ relationshipId: 'r', legalEntityId: 'le', legalEntity: 'Taruvel', kind: 'employee', state: 'active' }, 'noise'])).toHaveLength(1);
  });
});

describe('the headcount Home card', () => {
  it('keeps the well-formed points of whatever the server sent', () => {
    expect(headcountOf({ points: [{ month: '2026-10', on: '2026-10-31', active: 58 }, { month: '2026-11', on: '2026-11-14' }, null] })).toEqual([
      { month: '2026-10', on: '2026-10-31', active: 58 },
    ]);
    expect(headcountOf(null)).toEqual([]);
    expect(headcountOf({ points: 'none' })).toEqual([]);
  });

  it('labels a month in the reader\'s locale', () => {
    expect(monthLabel('2026-03', 'en')).toBe('Mar 2026');
    expect(monthLabel('2026-03', 'pt-BR')).toMatch(/mar/i);
    expect(monthLabel('oops', 'en')).toBe('oops');
  });
});

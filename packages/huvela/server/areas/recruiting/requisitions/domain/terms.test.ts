import { describe, expect, it } from 'vitest';
import type { Id } from '../../../../kernel/ids';
import { LocalDate } from '../../../../kernel/time';
import { type RequisitionTerms, budgetProblem, materialChanges, validityProblem } from './terms';

const id = (text: string) => text as Id;

const base: RequisitionTerms = {
  legalEntityId: id('le-1'),
  establishmentId: id('est-1'),
  unitId: id('unit-1'),
  jobId: id('job-1'),
  kind: 'new',
  costCentreId: id('cc-1'),
  slots: 3,
  budgetMin: '3000.00',
  budgetMax: '4000.00',
  currency: 'BRL',
  payPeriod: 'month',
  standing: false,
  validUntil: LocalDate.parse('2026-12-31'),
};

describe('what is material in an amendment', () => {
  it('needs no approval for fewer Slots, a lower ceiling or an earlier end', () => {
    expect(materialChanges(base, { ...base, slots: 2, budgetMax: '3900.00', validUntil: LocalDate.parse('2026-12-01') })).toEqual([]);
  });

  it('restarts approval for more Slots and a change of place, Job, kind or Cost Centre', () => {
    expect(materialChanges(base, { ...base, slots: 4 })).toEqual(['slots_added']);
    expect(materialChanges(base, { ...base, legalEntityId: id('le-2'), establishmentId: id('est-2'), unitId: id('unit-2'), jobId: id('job-2'), kind: 'replacement', costCentreId: null }))
      .toEqual(['legal_entity', 'establishment', 'unit', 'job', 'kind', 'cost_centre']);
  });

  it('restarts approval for a higher ceiling, a removed ceiling or one in another currency or period', () => {
    expect(materialChanges(base, { ...base, budgetMax: '4000.01' })).toEqual(['budget_ceiling']);
    expect(materialChanges(base, { ...base, budgetMax: null })).toEqual(['budget_ceiling']);
    expect(materialChanges(base, { ...base, currency: 'EUR' })).toEqual(['budget_ceiling']);
    expect(materialChanges(base, { ...base, payPeriod: 'year' })).toEqual(['budget_ceiling']);
    expect(materialChanges({ ...base, budgetMax: null }, { ...base, budgetMax: '9000.00' })).toEqual([]);
  });

  it('restarts approval for a later validity, a removed end or a change of the standing flag', () => {
    expect(materialChanges(base, { ...base, validUntil: LocalDate.parse('2027-01-31') })).toEqual(['validity']);
    expect(materialChanges(base, { ...base, validUntil: null })).toEqual(['validity']);
    expect(materialChanges({ ...base, validUntil: null }, base)).toEqual([]);
    expect(materialChanges(base, { ...base, standing: true })).toEqual(['standing']);
  });
});

describe('budget and validity', () => {
  it('takes no budget, or a currency, a period and a bound', () => {
    expect(budgetProblem({ budgetMin: null, budgetMax: null, currency: null, payPeriod: null })).toBeNull();
    expect(budgetProblem({ budgetMin: null, budgetMax: '5000', currency: 'BRL', payPeriod: 'month' })).toBeNull();
    expect(budgetProblem({ budgetMin: '1000', budgetMax: null, currency: null, payPeriod: 'month' })).toBe('budget_incomplete');
    expect(budgetProblem({ budgetMin: null, budgetMax: null, currency: 'BRL', payPeriod: 'month' })).toBe('budget_incomplete');
    expect(budgetProblem({ budgetMin: 'abc', budgetMax: null, currency: 'BRL', payPeriod: 'month' })).toBe('budget_invalid');
    expect(budgetProblem({ budgetMin: null, budgetMax: '0', currency: 'BRL', payPeriod: 'month' })).toBe('budget_invalid');
    expect(budgetProblem({ budgetMin: '5000', budgetMax: '4000', currency: 'BRL', payPeriod: 'month' })).toBe('budget_inverted');
  });

  it('needs an end of validity on a standing requisition, never in the past', () => {
    const today = LocalDate.parse('2026-11-14');
    expect(validityProblem({ standing: true, validUntil: null }, today)).toBe('valid_until_required');
    expect(validityProblem({ standing: false, validUntil: LocalDate.parse('2026-11-13') }, today)).toBe('valid_until_past');
    expect(validityProblem({ standing: true, validUntil: today }, today)).toBeNull();
    expect(validityProblem({ standing: false, validUntil: null }, today)).toBeNull();
  });
});

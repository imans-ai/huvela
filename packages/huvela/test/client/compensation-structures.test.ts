/**
 * The pure part of the compensation structures screens: the draft editor's rows and the content
 * they send, the structure form's route input, the bar geometry and where a refusal is shown;
 * and the percentages of the pay review and the Off-cycle Pay Change form.
 */
import { describe, expect, it } from 'vitest';
import {
  NONE, type OffCycleChangeView, barPosition, contentInput, offCycleFormState, offCycleInput, percentOf, placeFailure, proposedMidpoint, rangeRows,
  structureFormState, structureInput, upliftInput,
} from '../../app/areas/compensation/structures/model';

describe('the draft editor', () => {
  it('turns ranges into rows and back, Steps as code=value lines, leaving out rows without a grade', () => {
    const content = { ranges: [{ gradeId: 'g1', min: '1750.00', midpoint: '1950.00', max: '2150.00', steps: [{ code: 'S1', value: '1750.00' }, { code: 'S2', value: '2150.00' }] }] };
    const rows = rangeRows(content);
    expect(rows[0]?.steps).toBe('S1=1750.00\nS2=2150.00');
    expect(contentInput([...rows, { gradeId: NONE, min: '1', midpoint: '2', max: '3', steps: '' }])).toEqual(content);
  });

  it('proposes the midpoint halfway, and nothing without both ends', () => {
    expect(proposedMidpoint('1900', '2500')).toBe('2200.00');
    expect(proposedMidpoint('', '2500')).toBe('');
  });

  it('sends only the overrides that were filled in', () => {
    expect(upliftInput({ percent: ' 5 ', places: '2', multiple: '' }, { g1: '7', g2: ' ' })).toEqual({ percent: '5', overrides: { g1: '7' }, rounding: { places: 2, multiple: null } });
  });
});

describe('the structure form', () => {
  it('lets the pack propose the divisor and the payments when they are left empty', () => {
    const state = { ...structureFormState(null, { currency: 'brl' }), code: ' br-sp ', name: 'São Paulo', legalEntityIds: ['le-1'] };
    expect(structureInput(state)).toEqual({
      code: 'br-sp',
      name: 'São Paulo',
      currency: 'BRL',
      basis: 'monthly',
      referenceWeeklyHours: '40',
      referenceMeasure: 'base_only',
      stepEnforcement: 'envelope',
      scope: { legalEntityIds: ['le-1'], establishmentIds: [], workLocationIds: [], kinds: ['employee'] },
    });
    expect(structureInput({ ...state, monthlyDivisor: '220', paymentsPerYear: '13' })).toMatchObject({ monthlyDivisor: '220', paymentsPerYear: 13 });
  });
});

describe('the range bar and refusals', () => {
  it('places a value on the bar, clamped to its ends', () => {
    expect(barPosition('2200', '1900', '2500')).toBe(50);
    expect(barPosition('3000', '1900', '2500')).toBe(100);
    expect(barPosition('2000', '2000', '2000')).toBe(50);
  });

  it('marks the fields a refusal names and shows the rest in the error strip', () => {
    expect(placeFailure(['content.ranges.0.midpoint'], ['name', 'validFrom'])).toEqual({ fields: [], strip: true });
    expect(placeFailure(['code', 'scope.legalEntityIds'], ['code', 'name'])).toEqual({ fields: ['code'], strip: false });
  });
});

describe('the pay review and the Off-cycle Pay Change form', () => {
  it('shows a ratio as a percentage of one place, and nothing for none', () => {
    expect(percentOf('0.4500')).toBe('45.0');
    expect(percentOf('-0.1250')).toBe('-12.5');
    expect(percentOf('1.0833')).toBe('108.3');
    expect(percentOf(null)).toBeNull();
    expect(percentOf('')).toBeNull();
  });

  it('starts a new change empty and sends absolute monthly pay with no placement', () => {
    const state = offCycleFormState(null, { amount: '', effectiveDate: '2026-12-01' });
    expect(state).toEqual({ amount: '', effectiveDate: '2026-12-01', reasonCode: NONE, justification: '' });
    expect(offCycleInput({ ...state, amount: '3400,00', justification: ' Enquadramento. ' }, { relationshipId: 'r1', change: null })).toEqual({
      relationshipId: 'r1',
      effectiveDate: '2026-12-01',
      reasonCode: null,
      basePay: { amount: '3400.00', payUnit: 'monthly' },
      payPlacement: null,
      justification: 'Enquadramento.',
    });
  });

  it('revises a draft keeping its Pay Unit and placement', () => {
    const change: OffCycleChangeView = {
      id: 'c1',
      relationshipId: 'r1',
      personId: 'p1',
      legalEntityId: 'e1',
      name: 'Gustavo Siqueira',
      effectiveDate: '2026-12-01',
      reasonCode: 'merit',
      state: 'draft',
      proposal: { basePay: { amount: '18.50', payUnit: 'hourly' }, payPlacement: { stepCode: 'S2', gradeOverride: null } },
      justification: 'Ajuste.',
      review: null,
      approvalCaseId: null,
      movementId: null,
      version: 2,
      hidden: [],
    };
    const state = offCycleFormState(change, { amount: '', effectiveDate: '2027-01-01' });
    expect(state).toEqual({ amount: '18.50', effectiveDate: '2026-12-01', reasonCode: 'merit', justification: 'Ajuste.' });
    expect(offCycleInput(state, { relationshipId: 'r1', change })).toMatchObject({ basePay: { amount: '18.50', payUnit: 'hourly' }, payPlacement: { stepCode: 'S2' }, reasonCode: 'merit' });
  });
});

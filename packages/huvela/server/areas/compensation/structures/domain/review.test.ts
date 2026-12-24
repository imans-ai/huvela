import { describe, expect, it } from 'vitest';
import { positionOf } from './measure';
import { shapePlacement } from './placement';
import { NO_POLICIES, type ReviewFiguresInput, percent, reviewFigures } from './review';

const range = { min: '4500.00', midpoint: '5400.00', max: '6300.00', steps: [], stepEnforcement: 'envelope' as const };
const steps = {
  min: '2100.00',
  midpoint: '2400.00',
  max: '2700.00',
  steps: [{ code: 'S1', value: '2100.00' }, { code: 'S2', value: '2250.00' }, { code: 'S3', value: '2400.00' }, { code: 'S4', value: '2550.00' }, { code: 'S5', value: '2700.00' }],
  stepEnforcement: 'exact' as const,
};
const input = (overrides: Partial<ReviewFiguresInput>): ReviewFiguresInput => ({
  hire: false,
  promotion: false,
  offCycle: false,
  range,
  before: '5000.00',
  after: '5400.00',
  stepCode: null,
  policies: NO_POLICIES,
  ...overrides,
});
const codes = (outcome: ReturnType<typeof reviewFigures>) => outcome.warnings.map(warning => warning.code);

describe('the Range Position', () => {
  it('is (pay − minimum) ÷ (maximum − minimum), unclamped, with the compa-ratio against the midpoint', () => {
    const content = { gradeId: 'g', ...range };
    expect(positionOf('5400.00', content)).toMatchObject({ compaRatio: '1.0000', rangePosition: '0.5000', belowMinimum: false, aboveMaximum: false });
    expect(positionOf('4000.00', content)).toMatchObject({ rangePosition: '-0.2778', belowMinimum: true });
    expect(positionOf('6750.00', content)).toMatchObject({ rangePosition: '1.2500', aboveMaximum: true });
    expect(positionOf('2400.00', { gradeId: 'g', ...steps })).toMatchObject({ stepCode: 'S3' });
  });

  it('has no position for a zero-width range', () => {
    expect(positionOf('3000.00', { gradeId: 'g', min: '3000.00', midpoint: '3000.00', max: '3000.00', steps: [] })).toMatchObject({ rangePosition: null, compaRatio: '1.0000' });
  });
});

describe('reviewFigures', () => {
  it('says nothing about a pay inside the range, and exports the increase and the new position', () => {
    const outcome = reviewFigures(input({}));
    expect(outcome.warnings).toEqual([]);
    expect(outcome.increase).toBe('0.0800');
    expect(outcome.facts).toEqual({
      increase_percent: 8, new_range_position: 0.5, above_max: false, below_min: false, off_cycle: false, budget_exceeded: false, in_open_review: false, promotion: false, exception: false,
    });
  });

  it('warns below the minimum and above the maximum, and marks the case as an exception', () => {
    const below = reviewFigures(input({ after: '4200.00' }));
    expect(below.warnings).toEqual([{ code: 'below_minimum', params: { pay: '4200.00', min: '4500.00' } }]);
    expect(below.facts).toMatchObject({ below_min: true, exception: true });
    const aboveMax = reviewFigures(input({ after: '7000.00' }));
    expect(aboveMax.warnings).toEqual([{ code: 'above_maximum', params: { pay: '7000.00', max: '6300.00' } }]);
    expect(aboveMax.facts).toMatchObject({ above_max: true, exception: true, new_range_position: 1.3889 });
  });

  it('checks the Step: one the range lacks, a pay off the Step under exact enforcement, and no Step at all', () => {
    expect(codes(reviewFigures(input({ range: steps, after: '2400.00', stepCode: 'S9' })))).toEqual(['step_not_in_range']);
    expect(reviewFigures(input({ range: steps, after: '2300.00', stepCode: 'S3' })).warnings).toEqual([{ code: 'step_value_mismatch', params: { step: 'S3', value: '2400.00', pay: '2300.00' } }]);
    expect(codes(reviewFigures(input({ range: steps, after: '2300.00' })))).toEqual(['pay_not_on_step']);
    expect(codes(reviewFigures(input({ range: steps, after: '2400.00' })))).toEqual([]);
    expect(codes(reviewFigures(input({ range: { ...steps, stepEnforcement: 'envelope' }, after: '2300.00', stepCode: 'S3' })))).toEqual([]);
  });

  it('applies the policy parameters that are set, and only those', () => {
    const policies = { hireMaxRangePosition: '0.5', promotionMinIncrease: '0.05', promotionMaxIncrease: '0.2', promotionLandsAtRangeMinimum: true, exceptionIncreaseThreshold: '0.1' };
    expect(reviewFigures(input({ hire: true, before: null, after: '6000.00', policies })).warnings).toEqual([{ code: 'hire_above_policy', params: { position: '83.3', limit: '50.0' } }]);
    expect(codes(reviewFigures(input({ hire: true, before: null, after: '6000.00' })))).toEqual([]);
    expect(codes(reviewFigures(input({ promotion: true, before: '5300.00', after: '5400.00', policies })))).toEqual(['promotion_increase_below_policy']);
    expect(codes(reviewFigures(input({ promotion: true, before: '4600.00', after: '6000.00', policies })))).toEqual(['promotion_increase_above_policy']);
    expect(codes(reviewFigures(input({ promotion: true, before: '4000.00', after: '4400.00', policies })))).toEqual(['below_minimum', 'promotion_below_new_minimum']);
    const offCycle = reviewFigures(input({ offCycle: true, before: '5000.00', after: '5600.00', policies }));
    expect(offCycle.warnings).toEqual([{ code: 'increase_above_threshold', params: { increase: '12.0', limit: '10.0' } }]);
    expect(offCycle.facts).toMatchObject({ off_cycle: true, exception: true, increase_percent: 12 });
  });

  it('cannot place a pay without a range or a pay, and says nothing then', () => {
    expect(reviewFigures(input({ range: null }))).toMatchObject({ before: null, after: null, warnings: [], facts: { new_range_position: null, increase_percent: 8 } });
    expect(reviewFigures(input({ after: null }))).toMatchObject({ after: null, increase: null, warnings: [] });
  });

  it('prints fractions as percentages', () => {
    expect(percent('0.125')).toBe('12.5');
    expect(percent('-0.2778')).toBe('-27.8');
  });
});

describe('shapePlacement', () => {
  const grade = '0190a7a4-5f0e-7000-8000-000000000001';

  it('reads an empty or missing value as "derive from the Job"', () => {
    expect(shapePlacement(undefined)).toEqual({ value: { stepCode: null, gradeOverride: null }, issues: [] });
    expect(shapePlacement({})).toEqual({ value: { stepCode: null, gradeOverride: null }, issues: [] });
    expect(shapePlacement({ stepCode: ' S2 ', gradeOverride: null }).value).toEqual({ stepCode: 'S2', gradeOverride: null });
  });

  it('needs a reason for a grade override and refuses a malformed value', () => {
    expect(shapePlacement({ gradeOverride: { gradeId: grade, reason: 'Retenção de especialista' } }).value.gradeOverride).toEqual({ gradeId: grade, reason: 'Retenção de especialista' });
    expect(shapePlacement({ gradeOverride: { gradeId: grade, reason: ' ' } }).issues).toEqual([{ field: ['gradeOverride', 'reason'], rule: 'override_reason_required' }]);
    expect(shapePlacement({ gradeOverride: { gradeId: 'G4', reason: 'x' } }).issues).toEqual([{ field: ['gradeOverride', 'gradeId'], rule: 'grade_unknown' }]);
    expect(shapePlacement({ stepCode: 'S 2' }).issues).toEqual([{ field: ['stepCode'], rule: 'step_code_format' }]);
    expect(shapePlacement('S2').issues).toEqual([{ field: [], rule: 'placement_shape' }]);
  });
});

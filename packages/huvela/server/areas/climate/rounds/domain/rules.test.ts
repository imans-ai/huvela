import { describe, expect, it } from 'vitest';
import {
  chooseRelationship, coverageOf, dimensionMinimum, dimensionProblem, participationOf, reportingGroupMinimum, roundPlan, skippedByFatigue,
  suppressionForecast, tenureBandOf,
} from './rules';

describe('minimums per Group Dimension', () => {
  it('asks N of the structure, max(N + 2, 7) of a Reporting Group and max(N, 10) of a personal attribute', () => {
    expect(dimensionMinimum('unit_top', 5, false)).toBe(5);
    expect(dimensionMinimum('legal_entity', 6, false)).toBe(6);
    expect(dimensionMinimum('reporting_group', 5, false)).toBe(7);
    expect(dimensionMinimum('reporting_group', 8, false)).toBe(10);
    expect(dimensionMinimum('tenure_band', 5, false)).toBe(10);
    expect(dimensionMinimum('relationship_kind', 12, false)).toBe(12);
  });

  it('raises the Reporting Group minimum to 10 in a Series more frequent than every 90 days', () => {
    expect(reportingGroupMinimum(5, true)).toBe(10);
    expect(reportingGroupMinimum(9, true)).toBe(11);
  });

  it('refuses more than four dimensions, an unknown one, and Reporting Groups without unit_top', () => {
    expect(dimensionProblem(['unit_top', 'reporting_group', 'legal_entity', 'tenure_band'])).toBeNull();
    expect(dimensionProblem(['unit_top', 'reporting_group', 'legal_entity', 'tenure_band', 'establishment'])).toBe('too_many_dimensions');
    expect(dimensionProblem(['age_band'])).toBe('dimension_unknown');
    expect(dimensionProblem(['reporting_group'])).toBe('reporting_group_needs_unit_top');
  });
});

describe('the Release Plan of a Round', () => {
  it('has each dimension alone and the hierarchy pair, never another pair, with bands and Theme scores', () => {
    const plan = roundPlan({
      dimensions: ['unit_top', 'reporting_group', 'tenure_band'],
      minimum: 5,
      frequent: false,
      items: [
        { id: 'b_workload_1', theme: 'workload', type: 'scale', polarity: 'positive' },
        { id: 'b_workload_3', theme: 'workload', type: 'scale', polarity: 'negative' },
        { id: 'b_enps_1', theme: 'enps', type: 'nps', polarity: 'positive' },
        { id: 'x_improve', theme: null, type: 'text', polarity: 'positive' },
      ],
    });
    expect(plan.views).toEqual([
      { key: 'by_unit_top', groupBy: ['unit_top'] },
      { key: 'hierarchy', groupBy: ['unit_top', 'reporting_group'] },
      { key: 'by_tenure_band', groupBy: ['tenure_band'] },
    ]);
    expect(plan.dimensions).toEqual([
      { code: 'unit_top', minimum: 5 },
      { code: 'reporting_group', minimum: 7, nestedIn: 'unit_top' },
      { code: 'tenure_band', minimum: 10 },
    ]);
    expect(plan.bands.b_workload_1).toMatchObject({ 1: 'unfavourable', 5: 'favourable' });
    expect(plan.bands.b_workload_3).toMatchObject({ 1: 'favourable', 5: 'unfavourable' });
    expect(plan.bands.b_enps_1).toMatchObject({ 0: 'detractor', 7: 'passive', 10: 'promoter' });
    expect(plan.bands.x_improve).toBeUndefined();
    expect(plan.composites).toEqual([{ key: 'workload', items: ['b_workload_1', 'b_workload_3'], band: 'favourable' }]);
  });
});

describe('the fatigue rule', () => {
  it('skips a pulse, a mood check-in or a journey invitation after three in 30 days', () => {
    expect(skippedByFatigue('pulse', 2)).toBe(false);
    expect(skippedByFatigue('pulse', 3)).toBe(true);
    expect(skippedByFatigue('mood', 4)).toBe(true);
    expect(skippedByFatigue('journey', 3)).toBe(true);
  });

  it('never skips a general climate survey, an eNPS survey or a custom form', () => {
    expect(skippedByFatigue('climate', 5)).toBe(false);
    expect(skippedByFatigue('enps', 5)).toBe(false);
    expect(skippedByFatigue('custom', 5)).toBe(false);
  });
});

describe('Survey Coverage', () => {
  it('counts in scope and reachable, and labels a group under 70% not representative', () => {
    expect(coverageOf(20, 12)).toEqual({ inScope: 20, reachable: 12, coverage: 60, representative: false });
    expect(coverageOf(20, 14)).toEqual({ inScope: 20, reachable: 14, coverage: 70, representative: true });
    expect(coverageOf(0, 0)).toEqual({ inScope: 0, reachable: 0, coverage: null, representative: false });
    expect(participationOf(9, 12)).toBe(75);
    expect(participationOf(0, 0)).toBeNull();
  });
});

describe('the suppression forecast', () => {
  it('counts the cells whose expected answers would be under their minimum at each participation', () => {
    const forecast = suppressionForecast([{ admitted: 30, minimum: 7 }, { admitted: 10, minimum: 7 }, { admitted: 8, minimum: 10 }], { admitted: 48, minimum: 5 });
    expect(forecast).toHaveLength(10);
    expect(forecast[5]).toEqual({ participation: 60, hidden: 2, cells: 3, nothing: false });
    expect(forecast[9]).toEqual({ participation: 100, hidden: 1, cells: 3, nothing: false });
    expect(forecast[0]).toMatchObject({ participation: 10, hidden: 3, nothing: true });
  });
});

describe('group values', () => {
  it('bands tenure in whole years from the service start', () => {
    expect(tenureBandOf('2026-01-10', '2026-11-14')).toBe('under_1y');
    expect(tenureBandOf('2025-11-14', '2026-11-14')).toBe('y1_3');
    expect(tenureBandOf('2023-11-15', '2026-11-14')).toBe('y1_3');
    expect(tenureBandOf('2021-06-01', '2026-11-14')).toBe('over_5y');
  });

  it('takes one relationship per Person: by kind, then earliest start, then id', () => {
    const chosen = chooseRelationship([
      { relationshipId: 'b', kind: 'intern', start: '2020-01-01' },
      { relationshipId: 'c', kind: 'employee', start: '2024-01-01' },
      { relationshipId: 'a', kind: 'employee', start: '2024-01-01' },
    ]);
    expect(chosen?.relationshipId).toBe('a');
    expect(chooseRelationship([])).toBeNull();
  });
});

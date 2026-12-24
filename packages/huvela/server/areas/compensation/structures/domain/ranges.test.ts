import { describe, expect, it } from 'vitest';
import type { StructureContent } from '../schema';
import { compareContents, contentIssues, derive, uplift } from './ranges';

const content: StructureContent = {
  ranges: [
    { gradeId: 'g1', min: '1900.00', midpoint: '2200.00', max: '2500.00', steps: [] },
    { gradeId: 'g2', min: '1750.00', midpoint: '1950.00', max: '2150.00', steps: [{ code: 'S1', value: '1750.00' }, { code: 'S2', value: '1950.00' }, { code: 'S3', value: '2150.00' }] },
  ],
};
const grades = new Set(['g1', 'g2']);

describe('contentIssues', () => {
  it('accepts ordered ranges and Steps from the minimum to the maximum', () => {
    expect(contentIssues(content, grades)).toEqual([]);
  });

  it('names each broken rule with its path', () => {
    const broken: StructureContent = {
      ranges: [
        { gradeId: 'g1', min: '2300', midpoint: '2200', max: '2500', steps: [] },
        { gradeId: 'g1', min: '0', midpoint: '1', max: '2', steps: [] },
        { gradeId: 'gx', min: '100', midpoint: '150', max: '200', steps: [{ code: 'S1', value: '110' }, { code: 'S1', value: '105' }] },
      ],
    };
    expect(contentIssues(broken, grades)).toEqual([
      { path: ['ranges', '0', 'midpoint'], rule: 'range_order' },
      { path: ['ranges', '1', 'gradeId'], rule: 'grade_twice' },
      { path: ['ranges', '1', 'min'], rule: 'amount_positive' },
      { path: ['ranges', '2', 'gradeId'], rule: 'grade_unknown' },
      { path: ['ranges', '2', 'steps', '1', 'code'], rule: 'step_code_twice' },
      { path: ['ranges', '2', 'steps', '1', 'value'], rule: 'steps_ascending' },
      { path: ['ranges', '2', 'steps', '0', 'value'], rule: 'first_step_minimum' },
      { path: ['ranges', '2', 'steps', '1', 'value'], rule: 'last_step_maximum' },
    ]);
    expect(contentIssues({ ranges: [{ gradeId: 'g1', min: '1', midpoint: '2', max: '3', steps: [{ code: 'S1', value: '1' }] }] }, grades))
      .toContainEqual({ path: ['ranges', '0', 'steps'], rule: 'steps_at_least_two' });
  });
});

describe('uplift', () => {
  it('raises by the percentage or the grade\'s override and rounds once at the end, the Steps keeping the range\'s ends', () => {
    const raised = uplift(content, { percent: '4.5', overrides: { g2: '10' }, rounding: { places: 2 } });
    expect(raised.ranges[0]).toEqual({ gradeId: 'g1', min: '1985.50', midpoint: '2299.00', max: '2612.50', steps: [] });
    expect(raised.ranges[1]).toMatchObject({ min: '1925.00', midpoint: '2145.00', max: '2365.00' });
    expect(raised.ranges[1]!.steps.map(step => step.value)).toEqual(['1925.00', '2145.00', '2365.00']);
  });

  it('rounds to a multiple, half away from zero', () => {
    const raised = uplift(content, { percent: '4.5', rounding: { places: 2, multiple: '10' } });
    expect(raised.ranges[0]).toMatchObject({ min: '1990.00', midpoint: '2300.00', max: '2610.00' });
    const whole = uplift({ ranges: [{ gradeId: 'g1', min: '1000', midpoint: '1001', max: '1002', steps: [] }] }, { percent: '0.05', rounding: { places: 0 } });
    expect(whole.ranges[0]).toMatchObject({ min: '1001', midpoint: '1002', max: '1003' });
  });

  it('keeps a content valid after rounding', () => {
    expect(contentIssues(uplift(content, { percent: '3.33', rounding: { places: 0, multiple: '50' } }), grades)).toEqual([]);
  });
});

describe('derive and compare', () => {
  it('materialises explicit values from a factor', () => {
    const derived = derive(content, { factor: '0.88', rounding: { places: 2, multiple: '10' } });
    expect(derived.ranges[0]).toMatchObject({ min: '1670.00', midpoint: '1940.00', max: '2200.00' });
  });

  it('gives the delta per grade, the grades added and removed, and when a minimum falls', () => {
    const after: StructureContent = { ranges: [{ ...content.ranges[0]!, min: '1800.00' }, { gradeId: 'g3', min: '1', midpoint: '2', max: '3', steps: [] }] };
    expect(compareContents(content, after)).toEqual([
      expect.objectContaining({ gradeId: 'g1', change: 'changed', delta: { min: '-100.00', midpoint: '0.00', max: '0.00' }, minimumFalls: true }),
      expect.objectContaining({ gradeId: 'g3', change: 'added', delta: null }),
      expect.objectContaining({ gradeId: 'g2', change: 'removed', minimumFalls: true }),
    ]);
    expect(compareContents(content, content).map(delta => delta.change)).toEqual(['unchanged', 'unchanged']);
  });
});

import { describe, expect, it } from 'vitest';
import type { Id } from '../../../kernel/ids';
import { type ScaleVersionLink, areComparable, comparableVersions, scaleIssue } from './scale';

const link = (id: string, family: string, number: number, comparableWithPrevious: boolean): ScaleVersionLink =>
  ({ id: id as Id, family, number, comparableWithPrevious });
const text = (value: string) => ({ 'pt-br': value });
const levels = (count: number) => Array.from({ length: count }, (_, index) => ({ level: index + 1, name: text(`Nível ${index + 1}`), anchor: text('Faz') }));

describe('the shape of a scale version', () => {
  it('takes two to seven levels, numbered in order, each named and anchored', () => {
    expect(scaleIssue(levels(2))).toBeNull();
    expect(scaleIssue(levels(7))).toBeNull();
    expect(scaleIssue(levels(1))).toEqual({ issue: 'level_count', index: null });
    expect(scaleIssue(levels(8))).toEqual({ issue: 'level_count', index: null });
    expect(scaleIssue([levels(3)[0]!, { ...levels(3)[2]!, level: 3 }])).toEqual({ issue: 'level_order', index: 1 });
    expect(scaleIssue([...levels(2), { level: 3, name: text(' '), anchor: text('Faz') }])).toEqual({ issue: 'level_name_required', index: 2 });
    expect(scaleIssue([...levels(2), { level: 3, name: text('Três'), anchor: {} }])).toEqual({ issue: 'level_anchor_required', index: 2 });
  });
});

describe('comparability of scale versions', () => {
  // Family `p`: 1, 2 (comparable with 1), 3 (a break), 4 (comparable with 3). Family `e`: 1.
  const versions = [
    link('p1', 'p', 1, false),
    link('p2', 'p', 2, true),
    link('p3', 'p', 3, false),
    link('p4', 'p', 4, true),
    link('e1', 'e', 1, false),
  ];

  it('joins the unbroken run of versions declared comparable with the previous one', () => {
    expect(comparableVersions(versions, 'p1' as Id)).toEqual(['p1', 'p2']);
    expect(comparableVersions(versions, 'p2' as Id)).toEqual(['p1', 'p2']);
    expect(comparableVersions(versions, 'p4' as Id)).toEqual(['p3', 'p4']);
    expect(comparableVersions(versions, 'e1' as Id)).toEqual(['e1']);
    expect(comparableVersions(versions, 'unknown' as Id)).toEqual([]);
  });

  it('compares a version with itself and inside one run only, never across a break or a family', () => {
    expect(areComparable(versions, 'p3' as Id, 'p3' as Id)).toBe(true);
    expect(areComparable(versions, 'p1' as Id, 'p2' as Id)).toBe(true);
    expect(areComparable(versions, 'p2' as Id, 'p3' as Id)).toBe(false);
    expect(areComparable(versions, 'p1' as Id, 'p4' as Id)).toBe(false);
    expect(areComparable(versions, 'p1' as Id, 'e1' as Id)).toBe(false);
  });
});

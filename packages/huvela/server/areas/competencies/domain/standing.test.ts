import { describe, expect, it } from 'vitest';
import type { Id } from '../../../kernel/ids';
import type { LocalDate } from '../../../kernel/time';
import { type ActiveAssessment, latestByCompetency, standingOf, supersessionPlan } from './standing';

const id = (value: string) => value as Id;
const day = (value: string) => value as LocalDate;

function assessment(key: string, input: { competency: string; level: number; on: string; scale?: string; recordedAt?: string; version?: number }): ActiveAssessment {
  return {
    id: id(key),
    competencyId: id(input.competency),
    competencyVersionId: id(`${input.competency}-v1`),
    scaleVersionId: id(input.scale ?? 'p2'),
    level: input.level,
    assessedOn: day(input.on),
    sourceKind: 'review_result',
    sourceId: id(`review-${key}`),
    sourceVersion: input.version ?? 1,
    recordedAt: input.recordedAt ?? `${input.on}T12:00:00Z`,
  };
}

const sameFamily = (a: Id, b: Id) => a === b || (['p1', 'p2'].includes(a) && ['p1', 'p2'].includes(b));

describe('the latest assessed level', () => {
  it('takes the latest assessment on or before the date, the later recorded one on the same day', () => {
    const latest = latestByCompetency([
      assessment('old', { competency: 'c', level: 2, on: '2024-12-01' }),
      assessment('new', { competency: 'c', level: 3, on: '2025-12-01' }),
      assessment('future', { competency: 'c', level: 5, on: '2027-01-01' }),
      assessment('morning', { competency: 'd', level: 2, on: '2025-12-01', recordedAt: '2025-12-01T09:00:00Z' }),
      assessment('evening', { competency: 'd', level: 4, on: '2025-12-01', recordedAt: '2025-12-01T18:00:00Z' }),
    ], day('2026-11-14'));
    expect(latest.get(id('c'))?.id).toBe('new');
    expect(latest.get(id('d'))?.id).toBe('evening');
  });
});

describe('the standing', () => {
  it('gives the gap on comparable scales, none on others, and lists a competency assessed but no longer expected', () => {
    const entries = standingOf(
      [
        { competencyId: id('below'), expectedLevel: 3, scaleVersionId: id('p2') },
        { competencyId: id('above'), expectedLevel: 2, scaleVersionId: id('p2') },
        { competencyId: id('older-scale'), expectedLevel: 3, scaleVersionId: id('p2') },
        { competencyId: id('other-scale'), expectedLevel: 3, scaleVersionId: id('p2') },
        { competencyId: id('never'), expectedLevel: 3, scaleVersionId: id('p2') },
      ],
      [
        assessment('a', { competency: 'below', level: 2, on: '2025-12-01' }),
        assessment('b', { competency: 'above', level: 4, on: '2025-12-01' }),
        assessment('c', { competency: 'older-scale', level: 3, on: '2025-12-01', scale: 'p1' }),
        assessment('d', { competency: 'other-scale', level: 3, on: '2025-12-01', scale: 'e1' }),
        assessment('e', { competency: 'dropped', level: 4, on: '2025-12-01' }),
      ],
      day('2026-11-14'),
      sameFamily,
    );
    const view = Object.fromEntries(entries.map(entry => [entry.competencyId, { gap: entry.gap, incomparable: entry.incomparable, expected: entry.expectedLevel }]));
    expect(view).toEqual({
      'below': { gap: -1, incomparable: false, expected: 3 },
      'above': { gap: 2, incomparable: false, expected: 2 },
      'older-scale': { gap: 0, incomparable: false, expected: 3 },
      'other-scale': { gap: null, incomparable: true, expected: 3 },
      'never': { gap: null, incomparable: false, expected: 3 },
      'dropped': { gap: null, incomparable: false, expected: null },
    });
    expect(entries.map(entry => entry.competencyId).at(-1)).toBe('dropped');
  });
});

describe('supersession by a newer source version', () => {
  it('replaces each older row by the new row of its competency and drops those no longer rated', () => {
    const plan = supersessionPlan(
      [
        { id: id('r1'), competencyId: id('kept'), sourceVersion: 1 },
        { id: id('r2'), competencyId: id('gone'), sourceVersion: 1 },
        { id: id('r3'), competencyId: id('kept'), sourceVersion: 2 },
      ],
      2,
      new Set([id('kept')]),
    );
    expect([...plan.replaced]).toEqual([['r1', 'kept']]);
    expect(plan.dropped).toEqual(['r2']);
  });
});

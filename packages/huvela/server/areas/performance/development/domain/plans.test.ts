import { describe, expect, it } from 'vitest';
import { LocalDate } from '../../../../kernel/time';
import { gapsOf, isShippedKind, mayEdit, progressOf, startsAs } from './plans';

const on = LocalDate.parse('2026-03-10');
const day = (value: string) => LocalDate.parse(value);

describe('Development Plan rules', () => {
  it('starts the Person\'s own plan active and a manager\'s as a draft that only the manager edits', () => {
    expect(startsAs('person')).toBe('active');
    expect(startsAs('manager')).toBe('draft');
    expect(mayEdit('draft', 'manager', 'manager')).toBe(true);
    expect(mayEdit('draft', 'manager', 'person')).toBe(false);
    expect(mayEdit('active', 'manager', 'person')).toBe(true);
    expect(mayEdit('completed', 'person', 'person')).toBe(false);
    expect(mayEdit('cancelled', 'manager', 'manager')).toBe(false);
  });

  it('counts progress over actions not cancelled, with those overdue, and no percentage', () => {
    const progress = progressOf([
      { state: 'done', dueOn: day('2026-03-01') },
      { state: 'in_progress', dueOn: day('2026-03-09') },
      { state: 'not_started', dueOn: day('2026-03-10') },
      { state: 'not_started', dueOn: null },
      { state: 'cancelled', dueOn: day('2026-01-01') },
    ], on);
    expect(progress).toEqual({ done: 1, total: 4, overdue: 1 });
  });

  it('proposes one objective per gap the review left, at the expected level, skipping open objectives', () => {
    const review = 'review-1';
    const entries = [
      { competencyId: 'below', expectedLevel: 3, gap: -1, source: { kind: 'review_result', id: review } },
      { competencyId: 'met', expectedLevel: 3, gap: 0, source: { kind: 'review_result', id: review } },
      { competencyId: 'other-source', expectedLevel: 4, gap: -2, source: { kind: 'direct', id: 'x' } },
      { competencyId: 'other-review', expectedLevel: 4, gap: -2, source: { kind: 'review_result', id: 'review-0' } },
      { competencyId: 'unassessed', expectedLevel: 3, gap: null, source: null },
      { competencyId: 'open', expectedLevel: 5, gap: -2, source: { kind: 'review_result', id: review } },
    ];
    expect(gapsOf(entries, review, new Set(['open']))).toEqual([{ competencyId: 'below', targetLevel: 3 }]);
  });

  it('knows the shipped action kinds from the contributed ones', () => {
    expect(isShippedKind('course')).toBe(true);
    expect(isShippedKind('learning.course')).toBe(false);
  });
});

/**
 * A publication against the version before: added, changed and removed dates, and which of them are
 * late. Only a change to a version already published is late.
 */
import { describe, expect, it } from 'vitest';
import type { Id } from '../../../../kernel/ids';
import { LocalDate } from '../../../../kernel/time';
import { type PlanEntry, diffPlans } from './plan';

const R = 'relationship-1' as Id;
const T = 'template-version-1' as Id;
const day = (text: string) => LocalDate.parse(text);
const entry = (date: string, over: Partial<PlanEntry> = {}): PlanEntry => ({ relationshipId: R, date: day(date), kind: 'work', templateVersionId: T, content: null, label: null, ...over });
const TODAY = day('2026-11-14');
const notice = () => 7;

describe('diffPlans', () => {
  it('adds every date of a first publication, none of them late', () => {
    expect(diffPlans(null, [entry('2026-11-16'), entry('2026-11-17')], TODAY, notice)).toEqual([
      { relationshipId: R, date: '2026-11-16', change: 'added', late: false },
      { relationshipId: R, date: '2026-11-17', change: 'added', late: false },
    ]);
  });

  it('reports a changed, an added and a removed date, late inside the notice window', () => {
    const before = [entry('2026-11-16'), entry('2026-11-20'), entry('2026-11-25')];
    const after = [entry('2026-11-16', { kind: 'rest', templateVersionId: null }), entry('2026-11-25'), entry('2026-11-30')];
    expect(diffPlans(before, after, TODAY, notice)).toEqual([
      { relationshipId: R, date: '2026-11-16', change: 'changed', late: true },
      { relationshipId: R, date: '2026-11-20', change: 'removed', late: true },
      { relationshipId: R, date: '2026-11-30', change: 'added', late: false },
    ]);
  });

  it('compares ad-hoc segments by content, whatever order their keys come back in', () => {
    const content = { segments: [], attribution: 'start_date' as const, punchWindow: { leadSeconds: 0, lagSeconds: 0 }, holidayTreatment: 'off' as const };
    const reordered = { holidayTreatment: 'off' as const, punchWindow: { lagSeconds: 0, leadSeconds: 0 }, attribution: 'start_date' as const, segments: [] };
    expect(diffPlans([entry('2026-11-16', { templateVersionId: null, content })], [entry('2026-11-16', { templateVersionId: null, content: reordered })], TODAY, notice)).toEqual([]);
  });
});

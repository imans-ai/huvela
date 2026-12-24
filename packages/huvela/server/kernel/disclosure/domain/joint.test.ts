import { describe, expect, it } from 'vitest';
import { candidateCells } from './cells';
import { type CandidateCell, type DisclosureTable, JOINT_RULE_VERSION, cellKey, decideTable } from './joint';
import { revealsSmallChange } from './membership';
import { MINIMUM_FLOOR, minimumOf } from './minimum';

/** `count` member keys starting at `from`: `p<from>`, `p<from + 1>`... */
const people = (from: number, count: number) => Array.from({ length: count }, (_, index) => `p${from + index}`);
const cell = (fixed: Record<string, string | null>, members: readonly string[] | number, extra: Partial<CandidateCell> = {}): CandidateCell => ({ key: cellKey(fixed), fixed, members, ...extra });
const decisionOf = (result: ReturnType<typeof decideTable>, fixed: Record<string, string | null>) => result.cells[cellKey(fixed)];

describe('the minimum of a cell', () => {
  it('is the largest of the family\'s, the caller\'s and its dimensions\'', () => {
    expect(minimumOf({ family: 5 })).toBe(5);
    expect(minimumOf({ family: 5, caller: 10 })).toBe(10);
    expect(minimumOf({ family: 5, caller: 4, dimensions: [7, undefined] })).toBe(7);
  });

  it('never goes below the code floor of 3, whatever a source says', () => {
    expect(MINIMUM_FLOOR).toBe(3);
    expect(minimumOf({ family: 1, caller: 2 })).toBe(3);
  });

  it('applies to a cell through the dimensions it fixes', () => {
    const result = decideTable({
      minimum: { family: 5 },
      dimensions: [{ code: 'unit' }, { code: 'shift', minimum: 10 }],
      cells: [cell({}, people(1, 20)), cell({ shift: 'day' }, people(1, 12)), cell({ shift: 'night' }, people(13, 8))],
    });
    expect(result.minimums).toEqual({ [cellKey({})]: 5, [cellKey({ shift: 'day' })]: 10, [cellKey({ shift: 'night' })]: 10 });
    expect(decisionOf(result, { shift: 'night' })).toEqual({ decision: 'hidden', reason: 'below_minimum' });
    expect(decisionOf(result, { shift: 'day' })).toEqual({ decision: 'hidden', reason: 'complementary' });
    expect(decisionOf(result, {})).toEqual({ decision: 'shown', reason: null });
  });
});

describe('primary and complementary suppression', () => {
  it('hides a small cell and the smallest shown sibling, so the small one is not the total minus the rest', () => {
    const result = decideTable({
      minimum: { family: 5 },
      dimensions: [{ code: 'unit' }],
      cells: [cell({}, people(1, 15)), cell({ unit: 'assembly' }, people(1, 6)), cell({ unit: 'logistics' }, people(7, 7)), cell({ unit: 'quality' }, people(14, 2))],
    });
    expect(result.outcome).toBe('released');
    expect(result.algorithm).toBe(JOINT_RULE_VERSION);
    expect(decisionOf(result, { unit: 'quality' })).toEqual({ decision: 'hidden', reason: 'below_minimum' });
    expect(decisionOf(result, { unit: 'assembly' })).toEqual({ decision: 'hidden', reason: 'complementary' });
    expect(decisionOf(result, { unit: 'logistics' })).toEqual({ decision: 'shown', reason: null });
  });

  it('hides another sibling when the hidden ones together stay under the minimum', () => {
    const result = decideTable({
      minimum: { family: 5 },
      dimensions: [{ code: 'unit' }],
      cells: [
        cell({}, people(1, 22)), cell({ unit: 'a' }, people(1, 2)), cell({ unit: 'b' }, people(3, 2)),
        cell({ unit: 'c' }, people(5, 8)), cell({ unit: 'd' }, people(13, 10)),
      ],
    });
    // a and b together are 4: the total minus c and d would give a group of four.
    expect(decisionOf(result, { unit: 'c' })).toEqual({ decision: 'hidden', reason: 'hidden_mass' });
    expect(decisionOf(result, { unit: 'd' })).toEqual({ decision: 'shown', reason: null });
  });

  it('lists an empty cell as hidden, and a cell known to be empty does not count as a hidden member', () => {
    const fixed = { unit: 'b' };
    const base = { minimum: { family: 5 }, dimensions: [{ code: 'unit' }] };
    const unanswered = decideTable({ ...base, cells: [cell({}, people(1, 12)), cell({ unit: 'a' }, people(1, 12)), cell(fixed, [], { admitted: 4 })] });
    expect(decisionOf(unanswered, fixed)).toEqual({ decision: 'hidden', reason: 'below_minimum' });
    expect(decisionOf(unanswered, { unit: 'a' })?.decision).toBe('hidden');

    const knownEmpty = decideTable({ ...base, cells: [cell({}, people(1, 12)), cell({ unit: 'a' }, people(1, 12)), cell(fixed, [], { admitted: 0 })] });
    expect(decisionOf(knownEmpty, fixed)).toEqual({ decision: 'hidden', reason: 'below_minimum' });
    expect(decisionOf(knownEmpty, { unit: 'a' })).toEqual({ decision: 'shown', reason: null });
  });

  it('makes the whole table insufficient when the total is hidden', () => {
    const result = decideTable({
      minimum: { family: 5 },
      dimensions: [{ code: 'unit' }],
      cells: [cell({}, people(1, 4)), cell({ unit: 'a' }, people(1, 4))],
      items: [{ key: 'workload', bands: { p1: 'favourable' } }],
    });
    expect(result.outcome).toBe('insufficient');
    expect(Object.values(result.cells).every(decision => decision.decision === 'hidden')).toBe(true);
    expect(Object.values(result.items.workload ?? {}).every(decision => decision.decision === 'hidden')).toBe(true);
  });
});

describe('golden case: the Legal Entity of 11 and the residual group of 12', () => {
  // Thirty Respondents. Legal Entity le1 has p1..p11; the residual Reporting Group "Other teams"
  // has the same eleven and p12. No equation links the two dimensions, so without set
  // differences both are shown and the residual minus le1 is p12's answers.
  const rows = [
    ...people(1, 11).map(id => ({ id, group: { legal_entity: 'le1', reporting_group: 'residual' } })),
    { id: 'p12', group: { legal_entity: 'le2', reporting_group: 'residual' } },
    ...people(13, 18).map(id => ({ id, group: { legal_entity: 'le2', reporting_group: 'g2' } })),
  ];
  const dimensions = [{ code: 'legal_entity' }, { code: 'reporting_group', minimum: 7 }];
  const views = [{ key: 'by_entity', groupBy: ['legal_entity'] }, { key: 'by_group', groupBy: ['reporting_group'] }];

  it('hides the cells with the higher minimum that differ from a shown cell by one person', () => {
    const result = decideTable({ minimum: { family: 5 }, dimensions, cells: candidateCells({ views, rows }) });
    expect(decisionOf(result, { reporting_group: 'residual' })).toEqual({ decision: 'hidden', reason: 'set_difference' });
    // g2 (p13..p30) is le2 (p12..p30) without p12: the same subtraction from the other side.
    expect(decisionOf(result, { reporting_group: 'g2' })).toEqual({ decision: 'hidden', reason: 'set_difference' });
    expect(decisionOf(result, { legal_entity: 'le1' })).toEqual({ decision: 'shown', reason: null });
    expect(decisionOf(result, { legal_entity: 'le2' })).toEqual({ decision: 'shown', reason: null });
  });

  it('withdraws the view that lost more than half of its cells and keeps the other', () => {
    const result = decideTable({ minimum: { family: 5 }, dimensions, views, cells: candidateCells({ views, rows }) });
    expect(result.outcome).toBe('released');
    expect(result.views).toEqual({ by_entity: 'released', by_group: 'insufficient' });
    expect(decisionOf(result, { reporting_group: 'residual' })).toEqual({ decision: 'hidden', reason: 'view_insufficient' });
    expect(decisionOf(result, { legal_entity: 'le1' })).toEqual({ decision: 'shown', reason: null });
  });
});

describe('golden case: a free pair', () => {
  // A 4 × 4 cross of two independent dimensions, minimum 5. The small cells form two blocks
  // (rows 1–2 × columns 1–2 and rows 3–4 × columns 3–4) joined by one bridge cell (2, 3). Every
  // equation has at least two hidden members and every hidden mass reaches 5, yet the hidden mass
  // of rows 1 and 2 minus that of columns 1 and 2 is exactly the bridge cell.
  const small: Record<string, number> = { '1,1': 3, '1,2': 3, '2,1': 3, '2,2': 3, '2,3': 2, '3,3': 3, '3,4': 3, '4,3': 3, '4,4': 3 };
  const rows: { id: string; group: Record<string, string> }[] = [];
  for (let a = 1; a <= 4; a += 1) {
    for (let b = 1; b <= 4; b += 1) {
      const count = small[`${a},${b}`] ?? 6;
      for (let index = 0; index < count; index += 1) rows.push({ id: `r${a}c${b}-${index}`, group: { a: `a${a}`, b: `b${b}` } });
    }
  }
  const dimensions = [{ code: 'a' }, { code: 'b' }];
  const views = [{ key: 'pair', groupBy: ['a', 'b'] }];

  it('closes the bridge: one more cell of the bridge\'s equations is hidden', () => {
    const result = decideTable({ minimum: { family: 5 }, dimensions, cells: candidateCells({ views, rows }) });
    const hidden = Object.entries(small).map(([at]) => at.split(','));
    for (const [a, b] of hidden) expect(decisionOf(result, { a: `a${a}`, b: `b${b}` })).toEqual({ decision: 'hidden', reason: 'below_minimum' });
    const recoverable = Object.entries(result.cells).filter(([, decision]) => decision.reason === 'recoverable');
    expect(recoverable).toHaveLength(1);
    // The smallest shown cell of the bridge's row or column: (1, 3) and (2, 4) have 6; (1, 3) comes first.
    expect(recoverable[0]?.[0]).toBe(cellKey({ a: 'a1', b: 'b3' }));
    expect(result.outcome).toBe('released');
  });
});

describe('per item and detail', () => {
  const dimensions = [{ code: 'unit' }];
  const units = [cell({}, people(1, 24)), cell({ unit: 'a' }, people(1, 12)), cell({ unit: 'b' }, people(13, 12))];

  it('hides an item in a cell where too few gave a substantive answer, and its complement', () => {
    const bands = Object.fromEntries([...people(1, 3), ...people(13, 12)].map(id => [id, id === 'p1' ? 'unfavourable' : 'favourable']));
    const result = decideTable({ minimum: { family: 5 }, dimensions, cells: units, items: [{ key: 'growth', bands }] });
    expect(decisionOf(result, { unit: 'a' })?.decision).toBe('shown');
    expect(result.items.growth?.[cellKey({ unit: 'a' })]).toEqual({ decision: 'hidden', reason: 'below_minimum' });
    expect(result.items.growth?.[cellKey({ unit: 'b' })]).toEqual({ decision: 'hidden', reason: 'complementary' });
    expect(result.items.growth?.[cellKey({})]).toEqual({ decision: 'shown', reason: null });
  });

  it('hides another sibling when the hidden answers all fall in one band', () => {
    const cells = [
      cell({}, people(1, 30)), cell({ unit: 'a' }, people(1, 3)), cell({ unit: 'b' }, people(4, 3)),
      cell({ unit: 'c' }, people(7, 12)), cell({ unit: 'd' }, people(19, 12)),
    ];
    const bands = Object.fromEntries(people(1, 30).map((id, index) => [id, index < 6 ? 'unfavourable' : ['favourable', 'neutral'][index % 2]!]));
    const result = decideTable({ minimum: { family: 5 }, dimensions, cells, items: [{ key: 'workload', bands }] });
    // a and b are hidden and together six, but all six answered "unfavourable".
    expect(result.items.workload?.[cellKey({ unit: 'c' })]).toEqual({ decision: 'hidden', reason: 'one_band' });
    expect(result.items.workload?.[cellKey({ unit: 'd' })]).toEqual({ decision: 'shown', reason: null });
  });

  it('shows only bands below the detail minimum, and never leaves one band-only member in an equation', () => {
    const cells = [cell({}, people(1, 26)), cell({ unit: 'a' }, people(1, 7)), cell({ unit: 'b' }, people(8, 19))];
    const bands = Object.fromEntries(people(1, 26).map((id, index) => [id, ['favourable', 'neutral', 'unfavourable'][index % 3]!]));
    const result = decideTable({ minimum: { family: 5 }, dimensions, cells, items: [{ key: 'workload', bands }], detailMinimum: 10 });
    expect(result.items.workload?.[cellKey({ unit: 'a' })]).toEqual({ decision: 'band_only', reason: 'below_detail_minimum' });
    expect(result.items.workload?.[cellKey({ unit: 'b' })]).toEqual({ decision: 'band_only', reason: 'complementary' });
    expect(result.items.workload?.[cellKey({})]).toEqual({ decision: 'shown', reason: null });
    expect(result.cells[cellKey({ unit: 'a' })]?.decision).toBe('shown');
  });
});

describe('the options of ADR 0161', () => {
  const dimensions = [{ code: 'unit' }];
  const cells = [cell({}, people(1, 16)), cell({ unit: 'a' }, people(1, 8)), cell({ unit: 'b' }, people(9, 8))];

  it('are off unless asked for', () => {
    const result = decideTable({ minimum: { family: 5 }, dimensions, cells });
    expect(Object.values(result.cells).every(decision => decision.decision === 'shown')).toBe(true);
  });

  it('withhold a cell one contributor dominates, and its complement', () => {
    const contributions = Object.fromEntries(people(1, 16).map(id => [id, id === 'p1' ? 60_000 : 5_000]));
    const result = decideTable({ minimum: { family: 5 }, dimensions, cells, dominance: { contributions } });
    expect(decisionOf(result, { unit: 'a' })).toEqual({ decision: 'hidden', reason: 'dominance' });
    expect(decisionOf(result, { unit: 'b' })).toEqual({ decision: 'hidden', reason: 'complementary' });
  });

  it('withhold a cell under twenty whose contributors changed by one to the minimum less one', () => {
    const previous = { [cellKey({ unit: 'a' })]: [...people(1, 7), 'p99'], [cellKey({ unit: 'b' })]: people(9, 8) };
    const result = decideTable({ minimum: { family: 5 }, dimensions, cells, membershipChange: { previous } });
    expect(decisionOf(result, { unit: 'a' })).toEqual({ decision: 'hidden', reason: 'membership_change' });
    expect(decisionOf(result, { unit: 'b' })?.decision).toBe('hidden');
  });

  it('refuse a new release whose population differs by fewer than the minimum', () => {
    expect(revealsSmallChange(people(1, 20), people(1, 20), 5)).toBe(false);
    expect(revealsSmallChange(people(1, 20), people(1, 19), 5)).toBe(true);
    expect(revealsSmallChange(people(1, 20), people(1, 15), 5)).toBe(false);
  });
});

describe('tables the kernel refuses', () => {
  const base: DisclosureTable = { minimum: { family: 5 }, dimensions: [{ code: 'unit' }], cells: [] };

  it.each([
    ['an unknown dimension', { ...base, cells: [cell({ shift: 'day' }, 5)] }],
    ['two cells with the same values', { ...base, cells: [cell({}, 5), { key: 'other', fixed: {}, members: 5 }] }],
    ['children that do not add up to their parent', { ...base, cells: [cell({}, 10), cell({ unit: 'a' }, 6)] }],
    ['children that overlap', { ...base, cells: [cell({}, people(1, 10)), cell({ unit: 'a' }, people(1, 6)), cell({ unit: 'b' }, people(5, 4))] }],
    ['a cell outside every view', { ...base, views: [], cells: [cell({}, 5)], dimensions: [{ code: 'unit' }, { code: 'shift' }] }],
    ['items over counts', { ...base, cells: [cell({}, 5)], items: [{ key: 'q', bands: {} }] }],
  ])('refuses %s', (_, table) => {
    const withView = table.views?.length === 0 ? { ...table, views: [{ key: 'v', groupBy: ['unit'] }], cells: [cell({}, 5), cell({ shift: 'x' }, 5)] } : table;
    expect(() => decideTable(withView)).toThrow(TypeError);
  });
});

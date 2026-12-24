import { describe, expect, it } from 'vitest';
import { type AggregatedResponse, type CellResult, aggregateResponses } from './aggregate';
import { answerRows, parseDefinition } from './definition';
import { ANY, type Coordinate, suppressionLattice } from '../../disclosure';

const text = (en: string) => ({ en });

const pulse = parseDefinition({
  key: 'climate.pulse',
  title: text('Pulse'),
  items: [
    { id: 'workload', type: 'scale', text: text('Workload'), scale: { min: 1, max: 5 } },
    { id: 'recommend', type: 'nps', text: text('Recommend') },
    { id: 'growth', type: 'scale', text: text('Growth'), scale: { min: 1, max: 5 }, required: false },
    { id: 'comment', type: 'text', text: text('Comment'), required: false },
  ],
});

let sequence = 0;
/** A response from `unit` on `shift`, answering `workload` with `score`. */
function response(unit: string | null, shift: string | null, score = 3, extra: Record<string, number | string> = {}): AggregatedResponse {
  sequence += 1;
  return { group: { unit, shift }, answers: answerRows(pulse, { workload: score, recommend: (sequence % 11), ...extra }) };
}
const many = (count: number, unit: string, shift: string, score = 3) => Array.from({ length: count }, () => response(unit, shift, score));

const dimensions = ['unit', 'shift'];
const groupOf = (cell: CellResult) => cell.group;
const hiddenGroups = (cells: readonly CellResult[]) => cells.filter(cell => cell.suppressed).map(groupOf);
const shownGroups = (cells: readonly CellResult[]) => cells.filter(cell => !cell.suppressed).map(groupOf);

describe('primary suppression', () => {
  it('hides a whole collection smaller than the minimum group, its statistics and its texts', () => {
    const responses = [...many(3, 'quality', 'day'), response('quality', 'day', 1, { comment: 'Too much overtime' })];
    const result = aggregateResponses(pulse, responses, { dimensions, minGroupSize: 5 });
    expect(result.total).toEqual({ group: {}, suppressed: true });
    expect(result.texts).toEqual([{ item: 'comment', suppressed: true }]);
  });

  it('hides the final cell of a combination of filters that isolates one person, even when each filter alone is large', () => {
    const responses = [...many(9, 'assembly', 'day'), response('assembly', 'night', 1), ...many(6, 'quality', 'night'), ...many(6, 'quality', 'day')];
    const request = { dimensions, minGroupSize: 5 };
    expect(aggregateResponses(pulse, responses, { ...request, filters: { unit: 'assembly' } }).total.suppressed).toBe(false);
    expect(aggregateResponses(pulse, responses, { ...request, filters: { shift: 'night' } }).total.suppressed).toBe(false);
    expect(aggregateResponses(pulse, responses, { ...request, filters: { unit: 'assembly', shift: 'night' } }).total)
      .toEqual({ group: {}, suppressed: true });
  });

  it('suppresses nothing in an identified collection', () => {
    const result = aggregateResponses(pulse, [response('quality', 'day', 2)], { dimensions, minGroupSize: null, groupBy: ['unit'] });
    expect(result.total).toMatchObject({ suppressed: false, responses: 1 });
    expect(result.cells).toMatchObject([{ group: { unit: 'quality' }, suppressed: false, responses: 1 }]);
  });
});

describe('complementary suppression', () => {
  it('hides a second cell of a breakdown when only one is small, so the small one cannot be computed from the total', () => {
    const responses = [...many(6, 'assembly', 'day', 4), ...many(7, 'logistics', 'day', 2), ...many(2, 'quality', 'day', 1)];
    const result = aggregateResponses(pulse, responses, { dimensions, minGroupSize: 5, groupBy: ['unit'] });
    expect(result.total).toMatchObject({ suppressed: false, responses: 15 });
    expect(hiddenGroups(result.cells)).toEqual([{ unit: 'assembly' }, { unit: 'quality' }]);
    expect(shownGroups(result.cells)).toEqual([{ unit: 'logistics' }]);
  });

  it('refuses the filter that would difference out one person: the larger sibling of a small cell is hidden too', () => {
    const responses = [...many(5, 'assembly', 'day', 4), response('assembly', 'night', 1), ...many(8, 'logistics', 'night'), ...many(6, 'logistics', 'day')];
    const request = { dimensions, minGroupSize: 5 };
    const unit = aggregateResponses(pulse, responses, { ...request, filters: { unit: 'assembly' } });
    const day = aggregateResponses(pulse, responses, { ...request, filters: { unit: 'assembly', shift: 'day' } });
    expect(unit.total).toMatchObject({ suppressed: false, responses: 6 });
    // Six in assembly minus five on its day shift would be the night worker's answers.
    expect(day.total.suppressed).toBe(true);
  });

  it('decides each cell once, whether it is asked as a filter or as a group of a breakdown', () => {
    const responses = [...many(5, 'assembly', 'day'), response('assembly', 'night'), ...many(4, 'logistics', 'night'), ...many(7, 'logistics', 'day')];
    const request = { dimensions, minGroupSize: 5 };
    const broken = aggregateResponses(pulse, responses, { ...request, filters: { unit: 'assembly' }, groupBy: ['shift'] });
    for (const cell of broken.cells) {
      const filtered = aggregateResponses(pulse, responses, { ...request, filters: { unit: 'assembly', ...cell.group } });
      expect(filtered.total.suppressed, JSON.stringify(cell.group)).toBe(cell.suppressed);
    }
  });

  it('leaves no equation of the lattice with exactly one hidden member, so no hidden count follows from shown ones', () => {
    // A deterministic spread over three dimensions with many small cells.
    const atoms = [];
    for (let a = 0; a < 4; a += 1) {
      for (let b = 0; b < 3; b += 1) {
        for (let c = 0; c < 2; c += 1) atoms.push({ values: [`a${a}`, `b${b}`, `c${c}`], count: ((a * 7 + b * 5 + c * 3) % 9) });
      }
    }
    const nonEmpty = atoms.filter(atom => atom.count > 0);
    const lattice = suppressionLattice(nonEmpty, 3, 5);
    const values = [['a0', 'a1', 'a2', 'a3'], ['b0', 'b1', 'b2'], ['c0', 'c1']];
    const cells: Coordinate[][] = [[]];
    for (const dimension of values) {
      const next: Coordinate[][] = [];
      for (const cell of cells) for (const value of [ANY, ...dimension]) next.push([...cell, value]);
      cells.splice(0, cells.length, ...next);
    }
    let equations = 0;
    for (const parent of cells.filter(cell => lattice.count(cell) > 0)) {
      parent.forEach((coordinate, dimension) => {
        if (coordinate !== ANY) return;
        const children = values[dimension]!
          .map(value => parent.map((item, at) => (at === dimension ? value : item)))
          .filter(child => lattice.count(child) > 0);
        expect(children.reduce((sum, child) => sum + lattice.count(child), 0)).toBe(lattice.count(parent));
        const hidden = [parent, ...children].filter(member => lattice.hidden(member)).length;
        expect(hidden, JSON.stringify(parent)).not.toBe(1);
        equations += 1;
      });
    }
    expect(equations).toBeGreaterThan(40);
    for (const atom of nonEmpty.filter(item => item.count < 5)) expect(lattice.hidden(atom.values)).toBe(true);
  });
});

describe('statistics and texts', () => {
  it('give the mean, the distribution and the eNPS of a shown cell, and hide an optional item few answered', () => {
    const responses = [
      ...[1, 2, 3, 4, 5].map(score => response('assembly', 'day', score)),
      response('assembly', 'day', 5, { growth: 4 }),
    ];
    const result = aggregateResponses(pulse, responses, { dimensions, minGroupSize: 5 });
    expect(result.total).toMatchObject({
      suppressed: false,
      responses: 6,
      items: [
        {
          item: 'workload', suppressed: false, answered: 6, mean: 3.33,
          distribution: [{ value: '1', count: 1 }, { value: '2', count: 1 }, { value: '3', count: 1 }, { value: '4', count: 1 }, { value: '5', count: 2 }],
        },
        { item: 'recommend', suppressed: false, answered: 6, enps: expect.any(Number) },
        { item: 'growth', suppressed: true },
      ],
    });
  });

  it('give free text only for the whole collection, alphabetically rather than in answering order', () => {
    const comments = ['Zero complaints', 'More training', 'Better tools', 'Night bus', 'Agile', 'Quiet room'];
    const responses = comments.map(comment => response('assembly', 'day', 3, { comment }));
    const whole = aggregateResponses(pulse, responses, { dimensions, minGroupSize: 5 });
    expect(whole.texts).toEqual([{ item: 'comment', suppressed: false, answers: [...comments].sort() }]);
    expect(aggregateResponses(pulse, responses, { dimensions, minGroupSize: 5, groupBy: ['unit'] }).texts).toBeNull();
    expect(aggregateResponses(pulse, responses, { dimensions, minGroupSize: 5, filters: { unit: 'assembly' } }).texts).toBeNull();
    expect(JSON.stringify(aggregateResponses(pulse, responses, { dimensions, minGroupSize: 5, groupBy: ['shift'] }))).not.toContain('Agile');
  });

  it('refuses a dimension the collection does not have, and one both filtered and broken down', () => {
    expect(() => aggregateResponses(pulse, [], { dimensions, minGroupSize: 5, groupBy: ['salary_band'] })).toThrow(/not a dimension/);
    expect(() => aggregateResponses(pulse, [], { dimensions, minGroupSize: 5, filters: { person: 'x' } })).toThrow(/not a dimension/);
    expect(() => aggregateResponses(pulse, [], { dimensions, minGroupSize: 5, groupBy: ['unit'], filters: { unit: 'a' } })).toThrow(/both/);
  });
});

describe('not applicable and the newer item types', () => {
  const form = parseDefinition({
    key: 'services.feedback',
    title: text('Feedback'),
    items: [
      { id: 'intro', type: 'heading', text: text('Your request') },
      { id: 'support', type: 'scale', text: text('Support'), scale: { min: 1, max: 5 }, allowNotApplicable: true },
      { id: 'recommend', type: 'nps', text: text('Recommend'), allowNotApplicable: true },
      { id: 'solved', type: 'yes_no', text: text('Solved?') },
      { id: 'when', type: 'date', text: text('When?') },
      { id: 'hours', type: 'number', text: text('Hours'), decimals: 1 },
    ],
  });
  const answer = (support: number | string, recommend: number | string, solved: string): AggregatedResponse =>
    ({ group: {}, answers: answerRows(form, { support, recommend, solved, when: '2026-11-02', hours: 1.5 }) });
  const itemOf = (cell: CellResult, id: string) => (cell.suppressed ? undefined : cell.items.find(item => item.item === id));

  it('counts not applicable apart and leaves it out of the mean, the eNPS and the distribution', () => {
    const responses = [answer(5, 10, 'yes'), answer(3, 9, 'yes'), answer(4, 0, 'no'), answer('not_applicable', 'not_applicable', 'no'), answer('not_applicable', 10, 'yes')];
    const { total } = aggregateResponses(form, responses, { dimensions: [], minGroupSize: null });
    expect(itemOf(total, 'support')).toMatchObject({ answered: 3, notApplicable: 2, mean: 4 });
    expect(itemOf(total, 'support')).toMatchObject({ distribution: [1, 2, 3, 4, 5].map(point => ({ value: String(point), count: [3, 4, 5].includes(point) ? 1 : 0 })) });
    expect(itemOf(total, 'recommend')).toMatchObject({ answered: 4, notApplicable: 1, mean: 7.25, enps: 50 });
    expect(itemOf(total, 'recommend')).toMatchObject({ distribution: Array.from({ length: 11 }, (_, point) => ({ value: String(point), count: [0, 9, 10, 10].filter(answer => answer === point).length })) });
  });

  it('tallies yes and no, counts dates and numbers without listing them, and has no heading', () => {
    const { total } = aggregateResponses(form, [answer(5, 10, 'yes'), answer(3, 9, 'no'), answer(4, 0, 'yes')], { dimensions: [], minGroupSize: null });
    expect(total.suppressed ? [] : total.items.map(item => item.item)).toEqual(['support', 'recommend', 'solved', 'when', 'hours']);
    expect(itemOf(total, 'solved')).toMatchObject({ answered: 3, distribution: [{ value: 'yes', count: 2 }, { value: 'no', count: 1 }] });
    expect(itemOf(total, 'when')).toEqual({ item: 'when', type: 'date', suppressed: false, answered: 3, distribution: [] });
    expect(itemOf(total, 'hours')).toEqual({ item: 'hours', type: 'number', suppressed: false, answered: 3, distribution: [] });
  });

  it('hides an item when fewer than the minimum gave it a point, even if more answered not applicable', () => {
    const responses = [answer(2, 9, 'yes'), ...Array.from({ length: 5 }, () => answer('not_applicable', 8, 'no'))];
    const { total } = aggregateResponses(form, responses, { dimensions: [], minGroupSize: 5 });
    expect(itemOf(total, 'support')).toEqual({ item: 'support', type: 'scale', suppressed: true });
    expect(itemOf(total, 'recommend')).toMatchObject({ suppressed: false, answered: 6, notApplicable: 0 });
  });

  it('keeps the shape of an item that does not allow not applicable', () => {
    const { total } = aggregateResponses(pulse, [response('quality', 'day', 2)], { dimensions, minGroupSize: null });
    expect(itemOf(total, 'workload')).not.toHaveProperty('notApplicable');
  });
});

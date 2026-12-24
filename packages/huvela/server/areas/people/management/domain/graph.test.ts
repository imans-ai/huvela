import { describe, expect, it } from 'vitest';
import type { Id } from '../../../../kernel/ids';
import { LocalDate } from '../../../../kernel/time';
import {
  type Graph, type GraphAppointment, type GraphRelationship, NO_MANAGER, diffResolutions, firstCycle, reportsOf, resolveAll, resolveAtLevel,
  resolveForUnit, resolveManager, toIntervals,
} from './graph';

const day = (text: string) => LocalDate.parse(text);
const id = (name: string) => name as Id;
const ON = day('2026-11-14');

/** A relationship in `unit_head` mode in a unit, unless told otherwise. */
const person = (name: string, unit: string | null, extra: Partial<Omit<GraphRelationship, 'id'>> = {}): GraphRelationship => ({
  id: id(name), managed: true, mode: 'unit_head', explicitManagerId: null, unitId: unit === null ? null : id(unit), ...extra,
});
const explicit = (name: string, unit: string | null, manager: string): GraphRelationship => person(name, unit, { mode: 'explicit', explicitManagerId: id(manager) });

let appointments = 0;
const head = (unit: string, holder: string, from = '2020-01-01', until: string | null = null): GraphAppointment => ({
  id: id(`appointment-${(appointments += 1)}`), role: 'head', unitId: id(unit), coveredRelationshipId: null, relationshipId: id(holder), from: day(from), until: until === null ? null : day(until),
});
const actingUnit = (unit: string, holder: string, from: string, until: string): GraphAppointment => ({
  ...head(unit, holder, from, until), role: 'acting',
});
const actingFor = (covered: string, holder: string, from: string, until: string): GraphAppointment => ({
  id: id(`appointment-${(appointments += 1)}`), role: 'acting', unitId: null, coveredRelationshipId: id(covered), relationshipId: id(holder), from: day(from), until: day(until),
});

/** plant → (production, maintenance, quality); the plant manager heads the plant. */
const PARENTS: ReadonlyMap<Id, Id | null> = new Map([
  [id('group'), null],
  [id('plant'), id('group')],
  [id('production'), id('plant')],
  [id('maintenance'), id('plant')],
  [id('quality'), id('plant')],
]);

function graph(relationships: readonly GraphRelationship[], appointed: readonly GraphAppointment[], on = ON): Graph {
  return { on, relationships: new Map(relationships.map(item => [item.id, item])), parents: PARENTS, appointments: appointed };
}

const cast = [
  person('ceo', 'group'),
  person('plant-manager', 'plant'),
  person('coordinator', 'production'),
  person('operator', 'production'),
  person('maintenance-head', 'maintenance'),
  person('technician', 'maintenance'),
  person('analyst', 'quality'),
];
const heads = [head('group', 'ceo'), head('plant', 'plant-manager'), head('production', 'coordinator'), head('maintenance', 'maintenance-head')];

describe('who manages a relationship on a date', () => {
  it('explicit: the named manager', () => {
    const g = graph([...cast, explicit('assistant', 'production', 'plant-manager')], heads);
    expect(resolveManager(g, id('assistant'))).toEqual({ relationshipId: id('plant-manager'), source: 'explicit', substantiveRelationshipId: id('plant-manager') });
  });

  it('unit head: the head of the assigned unit', () => {
    expect(resolveManager(graph(cast, heads), id('operator'))).toEqual({ relationshipId: id('coordinator'), source: 'unit_head', substantiveRelationshipId: id('coordinator') });
  });

  it('the head\'s own manager walks up the tree', () => {
    expect(resolveManager(graph(cast, heads), id('coordinator'))).toEqual({ relationshipId: id('plant-manager'), source: 'inherited', substantiveRelationshipId: id('plant-manager') });
  });

  it('a vacant headship is inherited from the parent unit', () => {
    const g = graph(cast, heads);
    expect(resolveManager(g, id('analyst'))).toEqual({ relationshipId: id('plant-manager'), source: 'inherited', substantiveRelationshipId: id('plant-manager') });
    expect(resolveForUnit(g, id('quality'))).toMatchObject({ relationshipId: id('plant-manager'), source: 'inherited' });
  });

  it('a head whose relationship is not in force leaves the headship vacant', () => {
    const g = graph(cast.filter(item => item.id !== id('coordinator')), heads);
    expect(resolveManager(g, id('operator'))).toMatchObject({ relationshipId: id('plant-manager'), source: 'inherited' });
  });

  it('an explicit manager whose relationship ended gives none, never another manager', () => {
    const g = graph([...cast.filter(item => item.id !== id('plant-manager')), explicit('assistant', 'production', 'plant-manager')], heads);
    expect(resolveManager(g, id('assistant'))).toEqual(NO_MANAGER);
    expect(resolveAll(g).get(id('assistant'))).toMatchObject({ source: 'none', missing: true });
  });

  it('the top of the tree has nobody and is not missing a manager', () => {
    const resolved = resolveAll(graph(cast, heads));
    expect(resolved.get(id('ceo'))).toEqual({ ...NO_MANAGER, missing: false });
  });

  it('a non-employee relationship has no manager; nor does one with no unit and no line', () => {
    const g = graph([...cast, person('agency-worker', 'production', { managed: false }), person('unplaced', null)], heads);
    expect(resolveManager(g, id('agency-worker'))).toEqual(NO_MANAGER);
    expect(resolveAll(g).has(id('agency-worker'))).toBe(false);
    expect(resolveManager(g, id('unplaced'))).toEqual(NO_MANAGER);
  });
});

describe('an Acting Manager', () => {
  const away = actingUnit('maintenance', 'technician', '2026-11-01', '2026-11-30');

  it('over a unit stands in for the head inside the period, the absent head on record', () => {
    const g = graph(cast, [...heads, away]);
    expect(resolveManager(g, id('maintenance-head'))).toMatchObject({ relationshipId: id('plant-manager'), source: 'inherited' });
    const tech2 = person('technician-2', 'maintenance');
    expect(resolveManager(graph([...cast, tech2], [...heads, away]), tech2.id)).toEqual({ relationshipId: id('technician'), source: 'acting', substantiveRelationshipId: id('maintenance-head') });
    // The Acting Manager's own manager is above the unit they cover.
    expect(resolveManager(g, id('technician'))).toMatchObject({ relationshipId: id('plant-manager'), source: 'inherited' });
  });

  it('over a unit has no effect outside the period', () => {
    const tech2 = person('technician-2', 'maintenance');
    for (const on of ['2026-10-31', '2026-12-01']) {
      expect(resolveManager(graph([...cast, tech2], [...heads, away], day(on)), tech2.id)).toMatchObject({ relationshipId: id('maintenance-head'), source: 'unit_head' });
    }
  });

  it('over a vacant headship has no substantive holder', () => {
    const g = graph(cast, [...heads, actingUnit('quality', 'technician', '2026-11-01', '2026-11-30')]);
    expect(resolveManager(g, id('analyst'))).toEqual({ relationshipId: id('technician'), source: 'acting', substantiveRelationshipId: null });
  });

  it('over a named manager stands in for them inside the period only', () => {
    const relationships = [...cast, explicit('assistant', 'production', 'plant-manager')];
    const cover = actingFor('plant-manager', 'coordinator', '2026-11-01', '2026-11-30');
    expect(resolveManager(graph(relationships, [...heads, cover]), id('assistant'))).toEqual({ relationshipId: id('coordinator'), source: 'acting', substantiveRelationshipId: id('plant-manager') });
    // The unit head rule finds the plant manager too, so the cover applies to the coordinator's peers as well, never to themselves.
    expect(resolveManager(graph(relationships, [...heads, cover]), id('coordinator'))).toMatchObject({ relationshipId: id('plant-manager'), source: 'inherited' });
    expect(resolveManager(graph(relationships, [...heads, cover], day('2026-12-01')), id('assistant'))).toMatchObject({ relationshipId: id('plant-manager'), source: 'explicit' });
  });

  it('never shortens the chain: level two walks from the substantive holder', () => {
    const tech2 = person('technician-2', 'maintenance');
    const g = graph([...cast, tech2], [...heads, away]);
    expect(resolveAtLevel(g, tech2.id, 1)).toMatchObject({ relationshipId: id('technician'), source: 'acting' });
    expect(resolveAtLevel(g, tech2.id, 2)).toMatchObject({ relationshipId: id('plant-manager') });
    expect(resolveAtLevel(g, tech2.id, 3)).toMatchObject({ relationshipId: id('ceo') });
    expect(resolveAtLevel(g, tech2.id, 4)).toEqual(NO_MANAGER);
  });
});

describe('cycles over an interval', () => {
  it('finds none in a tree', () => {
    expect(firstCycle([graph(cast, heads)])).toBeNull();
  });

  it('finds a reporting line that returns through a headship', () => {
    // The plant manager reports explicitly to the coordinator, whose unit head is the plant manager.
    const relationships = cast.map(item => (item.id === id('plant-manager') ? explicit('plant-manager', 'plant', 'coordinator') : item));
    expect(firstCycle([graph(relationships, heads)])).toEqual({ on: ON, chain: expect.arrayContaining([id('plant-manager'), id('coordinator')]) });
  });

  it('finds one that only an acting appointment closes, on the first date it holds', () => {
    // The coordinator reports explicitly to the technician; the technician covers the plant from December.
    const relationships = cast.map(item => (item.id === id('coordinator') ? explicit('coordinator', 'production', 'technician') : item));
    const cover = actingUnit('plant', 'coordinator', '2026-12-01', '2026-12-31');
    const dates = ['2026-11-14', '2026-12-01', '2027-01-01'].map(day);
    const graphs = dates.map(on => graph(relationships, [...heads, cover], on));
    expect(firstCycle(graphs)).toEqual({ on: day('2026-12-01'), chain: expect.arrayContaining([id('coordinator'), id('technician')]) });
    expect(firstCycle([graphs[0]!, graphs[2]!])).toBeNull();
  });
});

describe('the projection', () => {
  it('turns segments into intervals, merging equal resolutions', () => {
    const g = graph(cast, heads);
    const away = actingUnit('maintenance', 'technician', '2026-11-01', '2026-11-30');
    const tech2 = person('technician-2', 'maintenance');
    const segments = [
      { from: day('2026-10-01'), edges: resolveAll(graph([...cast, tech2], [...heads, away], day('2026-10-01'))) },
      { from: day('2026-11-01'), edges: resolveAll(graph([...cast, tech2], [...heads, away], day('2026-11-01'))) },
      { from: day('2026-12-01'), edges: resolveAll(graph([...cast, tech2], [...heads, away], day('2026-12-01'))) },
    ];
    const intervals = toIntervals(segments).filter(item => item.reportRelationshipId === tech2.id);
    expect(intervals.map(item => [item.from, item.to, item.relationshipId, item.source])).toEqual([
      ['2026-10-01', '2026-11-01', id('maintenance-head'), 'unit_head'],
      ['2026-11-01', '2026-12-01', id('technician'), 'acting'],
      ['2026-12-01', null, id('maintenance-head'), 'unit_head'],
    ]);
    expect(toIntervals([{ from: day('2026-10-01'), edges: resolveAll(g) }]).every(item => item.to === null)).toBe(true);
  });

  it('lists reports at depth one and at every depth', () => {
    const edges = resolveAll(graph(cast, heads));
    expect(reportsOf(edges, [id('plant-manager')], 1).sort()).toEqual([id('analyst'), id('coordinator'), id('maintenance-head')].sort());
    expect(reportsOf(edges, [id('plant-manager')], Number.POSITIVE_INFINITY).sort()).toEqual(
      [id('analyst'), id('coordinator'), id('maintenance-head'), id('operator'), id('technician')].sort(),
    );
  });

  it('diffs who gains and loses a manager', () => {
    const before = resolveAll(graph(cast, heads));
    const after = resolveAll(graph(cast, [...heads, head('quality', 'technician')]));
    expect(diffResolutions(before, after)).toEqual([{
      relationshipId: id('analyst'),
      before: expect.objectContaining({ relationshipId: id('plant-manager'), source: 'inherited' }),
      after: expect.objectContaining({ relationshipId: id('technician'), source: 'unit_head' }),
    }]);
  });
});

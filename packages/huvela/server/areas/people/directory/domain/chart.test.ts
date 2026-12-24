import { describe, expect, it } from 'vitest';
import type { Id } from '../../../../kernel/ids';
import { type ChartInput, type ChartMemberInput, type UnitManagement, assembleChart } from './chart';

const id = (name: string) => name as Id;
const NOBODY: UnitManagement = { head: null, acting: null, inherited: null };

const member = (name: string, unit: string, extra: Partial<ChartMemberInput> = {}): ChartMemberInput => ({
  relationshipId: id(`r-${name}`),
  personId: id(`p-${name}`),
  name,
  initials: name.slice(0, 2).toUpperCase(),
  kind: 'employee',
  jobTitle: null,
  unitId: id(unit),
  dottedLineManagerIds: [],
  ...extra,
});

/** plant → (production → line, quality, maintenance); Quality's headship is vacant, Maintenance has an acting holder. */
function input(extra: Partial<ChartInput> = {}): ChartInput {
  const management: Record<string, UnitManagement> = {
    plant: { head: id('r-boss'), acting: null, inherited: null },
    production: { head: id('r-lead'), acting: null, inherited: null },
    quality: { head: null, acting: null, inherited: id('r-boss') },
    maintenance: { head: id('r-chief'), acting: id('r-deputy'), inherited: null },
  };
  return {
    units: [
      { id: id('plant'), parentId: null, name: 'Planta' },
      { id: id('production'), parentId: id('plant'), name: 'Produção' },
      { id: id('line'), parentId: id('production'), name: 'Linha 1' },
      { id: id('quality'), parentId: id('plant'), name: 'Qualidade' },
      { id: id('maintenance'), parentId: id('plant'), name: 'Manutenção' },
    ],
    management: unitId => management[unitId] ?? NOBODY,
    members: [
      member('boss', 'plant'),
      member('lead', 'production'),
      member('operator', 'production', { kind: 'intern', dottedLineManagerIds: [id('r-analyst')] }),
      member('analyst', 'quality'),
      member('chief', 'maintenance'),
      member('deputy', 'maintenance'),
      member('fitter', 'maintenance'),
    ],
    placeholders: new Map([[id('r-hidden'), id('production')]]),
    rootUnitId: null,
    depth: 1,
    dottedLines: false,
    ...extra,
  };
}

describe('the org chart window', () => {
  it('shows the top of the tree one level down, with heads, members and child counts', () => {
    const chart = assembleChart(input());
    expect(chart.rootUnitId).toBe('plant');
    expect(chart.path).toEqual([]);
    expect(chart.units.map(unit => [unit.id, unit.level, unit.expanded])).toEqual([
      ['plant', 0, true], ['production', 1, false], ['quality', 1, true], ['maintenance', 1, true],
    ]);
    const plant = chart.units[0]!;
    expect(plant.head).toMatchObject({ kind: 'person', name: 'boss' });
    expect(plant.members).toEqual([]);
    expect(chart.units[1]!.childCount).toBe(1);
  });

  it('labels a vacant headship and whom it resolves to, and the acting holder beside the substantive one', () => {
    const chart = assembleChart(input());
    const quality = chart.units.find(unit => unit.id === 'quality')!;
    expect(quality).toMatchObject({ vacant: true, head: null, acting: null, inheritedManager: { kind: 'person', name: 'boss' } });
    expect(quality.members.map(slot => (slot.kind === 'person' ? slot.name : slot.kind))).toEqual(['analyst']);
    const maintenance = chart.units.find(unit => unit.id === 'maintenance')!;
    expect(maintenance).toMatchObject({ vacant: false, head: { name: 'chief' }, acting: { name: 'deputy' }, inheritedManager: null });
    expect(maintenance.members.map(slot => (slot.kind === 'person' ? slot.name : slot.kind))).toEqual(['fitter']);
  });

  it('keeps a restricted person as a placeholder with nothing about them, and badges non-employees', () => {
    const chart = assembleChart(input({ rootUnitId: id('production') }));
    const production = chart.units[0]!;
    expect(production.members).toEqual([
      { kind: 'person', personId: 'p-operator', relationshipId: 'r-operator', name: 'operator', initials: 'OP', jobTitle: null, badge: 'intern' },
      { kind: 'restricted' },
    ]);
    expect(JSON.stringify(chart)).not.toContain('hidden');
  });

  it('shows a restricted head as a placeholder, not as vacant', () => {
    const chart = assembleChart(input({
      rootUnitId: id('production'),
      management: unitId => (unitId === 'production' ? { head: id('r-hidden'), acting: null, inherited: null } : NOBODY),
    }));
    const production = chart.units[0]!;
    expect(production).toMatchObject({ head: { kind: 'restricted' }, vacant: false });
    expect(production.members.filter(slot => slot.kind === 'restricted')).toHaveLength(0);
  });

  it('centres on a unit with the path up, and loads deeper levels lazily with no depth limit', () => {
    const one = assembleChart(input({ rootUnitId: id('production') }));
    expect(one.path).toEqual([{ id: 'plant', name: 'Planta' }]);
    expect(one.units.map(unit => unit.id)).toEqual(['production', 'line']);
    const deep = assembleChart(input({ depth: 10 }));
    expect(deep.units.map(unit => unit.id)).toEqual(['plant', 'production', 'line', 'quality', 'maintenance']);
    expect(assembleChart(input({ rootUnitId: id('unknown') })).rootUnitId).toBe('plant');
  });

  it('draws dotted lines only when asked', () => {
    expect(assembleChart(input({ depth: 3 })).dottedLines).toBeNull();
    const chart = assembleChart(input({ depth: 3, dottedLines: true }));
    expect(chart.dottedLines!.map(edge => [edge.from.name, edge.to.name])).toEqual([['operator', 'analyst']]);
  });

  it('is empty when there is no unit', () => {
    expect(assembleChart(input({ units: [] }))).toEqual({ rootUnitId: null, path: [], units: [], dottedLines: null });
  });
});

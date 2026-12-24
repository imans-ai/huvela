/**
 * The pure rules of the org chart screens: the windows of both views as graphs (the "+n" counts of
 * lazy branches, dotted lines as dashed edges, a restricted person as a placeholder), merging of
 * lazily loaded windows, the ticks and limits of the "as of" control, and the phone's focus card.
 */
import { describe, expect, it } from 'vitest';
import { changeTicks, focusCard, mergeReports, reportsGraph, unitGraph, unitSummaryOf } from '../../app/areas/people/directory/chart-graph';
import type { ChartEdge, ChartPerson, ChartUnit, ReportNode } from '../../app/areas/people/directory/types';

const person = (name: string): ChartPerson => ({
  kind: 'person', personId: `p-${name}`, relationshipId: `r-${name}`, name, initials: name.slice(0, 2), jobTitle: null, badge: null,
});

const unit = (id: string, parentId: string | null, childCount: number): ChartUnit => ({
  id, name: id.toUpperCase(), parentId, level: 0, childCount, expanded: true, head: null, vacant: true, acting: null, inheritedManager: null, members: [],
});

describe('the units view as a graph', () => {
  it('draws a parent-to-child edge for every loaded unit and counts what is not loaded as "more"', () => {
    const graph = unitGraph([unit('group', null, 2), unit('ops', 'group', 3), unit('sales', 'group', 0)]);
    expect(graph.edges.map(edge => [edge.source, edge.target, edge.style])).toEqual([['group', 'ops', 'solid'], ['group', 'sales', 'solid']]);
    expect(graph.nodes.map(node => [node.id, node.more])).toEqual([['group', 0], ['ops', 3], ['sales', 0]]);
    expect(graph.nodes[1]).toMatchObject({ label: 'OPS', data: { id: 'ops' } });
  });

  it('merges a lazily loaded window, the later one replacing the earlier one for the same unit', () => {
    const first = [unit('group', null, 1), unit('ops', 'group', 2)];
    const second = [unit('ops', 'group', 2), unit('line', 'ops', 0), unit('quality', 'ops', 0)];
    const graph = unitGraph([...first, ...second]);
    expect(graph.nodes.map(node => node.id)).toEqual(['group', 'ops', 'line', 'quality']);
    expect(graph.nodes.find(node => node.id === 'ops')!.more).toBe(0);
  });

  it('leaves out an edge to a parent that is not loaded (a window centred below the top)', () => {
    expect(unitGraph([unit('ops', 'group', 0)]).edges).toEqual([]);
  });
});

const report = (name: string, parent: string | null, childCount = 0, extra: Partial<ReportNode> = {}): ReportNode => ({
  id: `r-${name}`, parentId: parent === null ? null : `r-${parent}`, slot: person(name), unitName: null, level: 0, childCount, ...extra,
});

describe('the people view as a graph', () => {
  const nodes = [
    report('boss', null, 2),
    report('ana', 'boss', 1),
    { ...report('ghost', 'boss', 0), id: 'restricted-1', slot: { kind: 'restricted' } as const },
  ];

  it('draws reporting lines as solid edges and a restricted person as a placeholder with its label', () => {
    const graph = reportsGraph(nodes, null, 'Restricted');
    expect(graph.edges.map(edge => [edge.source, edge.target, edge.style])).toEqual([['r-boss', 'r-ana', 'solid'], ['r-boss', 'restricted-1', 'solid']]);
    const ghost = graph.nodes.find(node => node.id === 'restricted-1')!;
    expect(ghost).toMatchObject({ placeholder: true, label: 'Restricted' });
    expect(graph.nodes.find(node => node.id === 'r-ana')).toMatchObject({ placeholder: false, label: 'ana', more: 1 });
  });

  it('draws a dotted-line manager as a dashed edge from the manager, only between drawn people', () => {
    const dotted: ChartEdge[] = [
      { from: person('ana'), to: person('boss') },
      { from: person('ana'), to: person('outsider') },
    ];
    const graph = reportsGraph(nodes, dotted, 'Restricted');
    const dashed = graph.edges.filter(edge => edge.style === 'dashed');
    expect(dashed).toEqual([{ id: 'dotted:r-boss>r-ana', source: 'r-boss', target: 'r-ana', style: 'dashed' }]);
  });

  it('merges windows by id, the later one winning', () => {
    const merged = mergeReports(nodes, [report('ana', 'boss', 0), report('caio', 'ana')]);
    expect(merged.map(node => node.id)).toEqual(['r-boss', 'r-ana', 'restricted-1', 'r-caio']);
    expect(merged.find(node => node.id === 'r-ana')!.childCount).toBe(0);
  });
});

describe('the "as of" control', () => {
  const changes = [
    { on: '2014-09-01', opens: 15, changes: 0, closes: 0 },
    { on: '2026-01-15', opens: 0, changes: 1, closes: 0 },
    { on: '2027-01-14', opens: 1, changes: 1, closes: 0 },
  ];

  it('turns each change date into a tick with the label the page describes', () => {
    expect(changeTicks(changes, change => `${change.opens + change.changes + change.closes} units`)).toEqual([
      { date: '2014-09-01', label: '15 units' }, { date: '2026-01-15', label: '1 units' }, { date: '2027-01-14', label: '2 units' },
    ]);
  });
});

describe('the phone focus card', () => {
  const graph = unitGraph([unit('group', null, 2), unit('ops', 'group', 1), unit('sales', 'group', 0), unit('line', 'ops', 0)]);

  it('shows the focused node with its parent above and its children below', () => {
    const card = focusCard(graph, 'ops');
    expect([card.parent?.id, card.node?.id, card.children.map(node => node.id)]).toEqual(['group', 'ops', ['line']]);
  });

  it('starts at the top when nothing is selected, or the selection is gone', () => {
    expect(focusCard(graph, null).node?.id).toBe('group');
    expect(focusCard(graph, 'gone').node?.id).toBe('group');
    expect(focusCard(graph, 'group').parent).toBeNull();
    expect(focusCard(graph, 'group').children.map(node => node.id)).toEqual(['ops', 'sales']);
  });

  it('is empty for an empty chart', () => {
    expect(focusCard({ nodes: [], edges: [] }, null)).toEqual({ parent: null, node: null, children: [] });
  });
});

describe('what the structure chart says about a unit\'s people', () => {
  it('carries the head, the acting holder, whether it is vacant and the headcount', () => {
    const maintenance: ChartUnit = { ...unit('maintenance', 'plant', 0), vacant: false, head: person('chefe'), acting: person('vice'), members: [person('a'), { kind: 'restricted' }] };
    expect(unitSummaryOf(maintenance)).toEqual({
      head: { kind: 'person', name: 'chefe' }, vacant: false, acting: { kind: 'person', name: 'vice' }, headcount: 4,
    });
  });

  it('keeps a restricted head a placeholder, with no name, and a vacant headship vacant', () => {
    const sales: ChartUnit = { ...unit('sales', 'group', 0), vacant: false, head: { kind: 'restricted' } };
    expect(unitSummaryOf(sales)).toMatchObject({ head: { kind: 'restricted', name: '' }, vacant: false, headcount: 1 });
    expect(unitSummaryOf(unit('quality', 'plant', 0))).toEqual({ head: null, vacant: true, acting: null, headcount: 0 });
  });
});

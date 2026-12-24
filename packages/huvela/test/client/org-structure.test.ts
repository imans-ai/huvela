/**
 * The pure rules of the organisation structure screens: the unit tree as rows with expansion and
 * search, the picker options, what changed between versions, form states turned into route input,
 * and the allocation total.
 */
import { describe, expect, it } from 'vitest';
import {
  NONE, type UnitNode, allocationStatus, ancestorsOf, costCentreInput, initiallyExpanded, jobChanges, jobFamilyInput, jobFormState, jobInput, jobLevelInput,
  jobLevelSchema, ladderInput, placeFailure, sharePercent, subtreeOf, treeOptions, unitChanges, unitFormState, unitInput, unitSchema, visibleRows,
} from '../../app/areas/org/structure/model';
import { changeTicks, initiallyFolded, moveDate, moveRefusal, unitsGraph } from '../../app/areas/org/structure/graph';

const node = (id: string, parentId: string | null, depth: number, name: string, childCount = 0): UnitNode => ({
  id, parentId, name, depth, childCount,
  typeCode: 'department', legalEntityId: null, legalEntityName: null, defaultCostCentreId: null, defaultCostCentreCode: null, defaultCostCentreName: null,
  openedOn: '2020-01-01', closedOn: null, nextChangeOn: null, version: 1,
});

/** Depth first, as the tree route answers. */
const units = [
  node('group', null, 0, 'Grupo Taruvel', 2),
  node('operations', 'group', 1, 'Operações', 1),
  node('plant', 'operations', 2, 'Fábrica Manaus', 1),
  node('quality', 'plant', 3, 'Qualidade'),
  node('corporate', 'group', 1, 'Corporativo', 1),
  node('people', 'corporate', 2, 'Pessoas'),
];

describe('the unit tree as rows', () => {
  it('opens on the first two levels and hides what sits under a closed unit', () => {
    const expanded = initiallyExpanded(units);
    expect([...expanded]).toEqual(['group', 'operations', 'corporate']);
    expect(visibleRows(units, expanded, '').map(row => row.node.id)).toEqual(['group', 'operations', 'plant', 'corporate', 'people']);
    expect(visibleRows(units, new Set(['group']), '').map(row => row.node.id)).toEqual(['group', 'operations', 'corporate']);
  });

  it('reveals a match and its ancestors, ignoring accents and case', () => {
    const rows = visibleRows(units, new Set(), 'qualidade');
    expect(rows.map(row => [row.node.id, row.match, row.expanded])).toEqual([
      ['group', false, true], ['operations', false, true], ['plant', false, true], ['quality', true, false],
    ]);
    expect(visibleRows(units, new Set(), 'OPERACOES').map(row => row.node.id)).toEqual(['group', 'operations']);
    expect(ancestorsOf(units, 'quality')).toEqual(['group', 'operations', 'plant']);
  });

  it('gives a picker nested options and the subtree a unit cannot move under', () => {
    expect(treeOptions(units)[0]).toMatchObject({ value: 'group', children: [{ value: 'operations' }, { value: 'corporate' }] });
    expect(subtreeOf(units, 'operations')).toEqual(['operations', 'plant', 'quality']);
    expect(subtreeOf(units, null)).toEqual([]);
  });
});

describe('versions', () => {
  it('name what changed from the version before', () => {
    const before = { name: 'Recursos Humanos', parentId: 'corporate', typeCode: 'department', defaultCostCentreId: null, legalEntityId: null };
    expect(unitChanges(null, before)).toEqual([]);
    expect(unitChanges(before, { ...before, name: 'Pessoas', parentId: 'group' })).toEqual(['name', 'parent']);
    const job = {
      title: 'Analista', description: null, usableAsFunction: false, packData: {},
      familyId: null, levelId: null, summary: null, responsibilities: [], requirements: null, workingConditions: null, internallyVisible: true,
    };
    expect(jobChanges(job, { ...job, description: '', usableAsFunction: true })).toEqual(['function']);
    expect(jobChanges(job, { ...job, internallyVisible: false })).toEqual(['visibility']);
    expect(jobChanges(job, { ...job, levelId: 'p1', responsibilities: ['Inspecionar lotes.'] })).toEqual(['architecture', 'job_description']);
  });
});

describe('forms', () => {
  it('turn a unit into the next version\'s input, and need a reason for a Correction', () => {
    const state = unitFormState(units[2]!, { on: '2026-11-14' });
    expect(unitInput({ ...state, name: ' Fábrica ' })).toEqual({
      name: 'Fábrica', parentId: 'operations', typeCode: 'department', defaultCostCentreId: null, legalEntityId: null, validFrom: '2026-11-14', kind: 'change', reason: null,
    });
    expect(unitSchema.safeParse({ ...state, kind: 'correction' }).success).toBe(false);
    expect(unitFormState(null, { on: '2026-11-14', parentId: 'group' })).toMatchObject({ parentId: 'group', name: '' });
  });

  it('leave empty attribute values and empty pack parts out of a Job', () => {
    const state = { ...jobFormState(null, { on: '2026-11-14' }), code: 'ope-01', title: 'Operador', packData: { br: { cbo: '' }, generic: {} } };
    expect(jobInput(state)).toMatchObject({ code: 'ope-01', packData: {}, description: null, internallyVisible: true });
    expect(jobInput({ ...state, internallyVisible: false }).internallyVisible).toBe(false);
    expect(jobInput({ ...state, packData: { br: { cbo: '784205' } } }).packData).toEqual({ br: { cbo: '784205' } });
    expect(costCentreInput({ code: 'CC-1', name: 'Adm', parentId: '', legalEntityId: '', activeFrom: '2020-01-01', activeUntil: '' }))
      .toEqual({ code: 'CC-1', name: 'Adm', parentId: null, legalEntityId: null, activeFrom: '2020-01-01', activeUntil: null });
  });

  it('send a Job\'s family, level and description, with "none" as no family or level and empty requirements as none', () => {
    const state = { ...jobFormState(null, { on: '2026-11-14' }), code: 'ANA', title: 'Analista' };
    expect(jobInput(state)).toMatchObject({ familyId: null, levelId: null, summary: null, responsibilities: [], requirements: null, workingConditions: null });
    const described = jobInput({
      ...state,
      familyId: 'quality',
      levelId: 'p1',
      responsibilities: 'Inspecionar lotes.\n\n  Tratar não conformidades. ',
      educationCode: 'bachelor',
      experienceMonths: '24',
      languages: [{ name: ' Inglês ', level: 'B1', strength: 'preferred' }, { name: ' ', level: '', strength: 'required' }],
    });
    expect(described).toMatchObject({
      familyId: 'quality',
      levelId: 'p1',
      responsibilities: ['Inspecionar lotes.', 'Tratar não conformidades.'],
      requirements: {
        education: { code: 'bachelor', strength: 'required' },
        experienceMonths: { months: 24, strength: 'preferred' },
        languages: [{ name: 'Inglês', level: 'B1', strength: 'preferred' }],
      },
    });
    expect(jobFormState(null, { on: '2026-11-14' })).toMatchObject({ familyId: NONE, levelId: NONE, educationCode: NONE });
  });

  it('turn families, levels and a ladder into route input', () => {
    expect(jobFamilyInput({ code: ' ops ', name: 'Operações', description: '', parentId: NONE, activeFrom: '2020-01-01', activeUntil: '' }))
      .toEqual({ code: 'ops', name: 'Operações', description: null, parentId: null, activeFrom: '2020-01-01', activeUntil: null });
    const level = { code: 'P1', name: 'Profissional I', track: 'individual_contributor' as const, rankInTrack: '3', comparableRank: '', scopeText: '', activeFrom: '2020-01-01', activeUntil: '' };
    expect(jobLevelInput(level)).toMatchObject({ rankInTrack: 3, comparableRank: null, scopeText: null });
    expect(jobLevelSchema.safeParse({ ...level, rankInTrack: '0' }).success).toBe(false);
    expect(ladderInput({
      baseTitle: ' Analista ', codePrefix: 'ANA', validFrom: '2026-11-01',
      levels: [{ levelId: 'p1', title: 'Analista I', include: true }, { levelId: 'p2', title: 'Analista II', include: false }, { levelId: 'p3', title: ' ', include: true }],
    }, 'quality')).toEqual({ familyId: 'quality', baseTitle: 'Analista', codePrefix: 'ANA', validFrom: '2026-11-01', levels: [{ levelId: 'p1', title: 'Analista I' }] });
  });

  it('put a refusal on the field it names, else in the strip', () => {
    expect(placeFailure(['costAllocation.0', 'name'], ['name', 'costAllocation'])).toEqual({ fields: ['costAllocation', 'name'], strip: false });
    expect(placeFailure(['packData.br.cbo'], ['code'])).toEqual({ fields: [], strip: true });
  });
});

describe('the allocation editor', () => {
  it('tells under, over and complete apart without floating-point error', () => {
    expect(allocationStatus([])).toBe('empty');
    expect(allocationStatus([{ costCentreId: 'a', share: '0.1' }, { costCentreId: 'b', share: '0.2' }, { costCentreId: 'c', share: '0.7' }])).toBe('complete');
    expect(allocationStatus([{ costCentreId: 'a', share: '0.6' }])).toBe('under');
    expect(allocationStatus([{ costCentreId: 'a', share: '0.6' }, { costCentreId: 'b', share: '0.5' }])).toBe('over');
    expect(allocationStatus([{ costCentreId: 'a', share: '0.6' }, { costCentreId: 'a', share: '0.4' }])).toBe('duplicate');
    expect(allocationStatus([{ costCentreId: '', share: '1' }])).toBe('invalid');
    expect(sharePercent('0.6')).toBe(60);
  });
});

describe('the unit panel registry', () => {
  it('orders panels and replaces one registered again under its id', async () => {
    const { registerUnitPanel, unitPanels } = await import('../../app/areas/org/structure/panels');
    const component = {};
    registerUnitPanel({ id: 'test.members', labelKey: 'huvela.test.members', order: 20, component });
    registerUnitPanel({ id: 'test.head', labelKey: 'huvela.test.head', order: 10, component });
    registerUnitPanel({ id: 'test.members', labelKey: 'huvela.test.members_v2', order: 20, component });
    expect(unitPanels().filter(panel => panel.id.startsWith('test.')).map(panel => panel.labelKey)).toEqual(['huvela.test.head', 'huvela.test.members_v2']);
  });
});

describe('the units chart', () => {
  it('draws every unit as a node and every parent as a solid edge, with what is known about its people', () => {
    const summary = { head: { kind: 'person' as const, name: 'Rita Moura' }, vacant: false, acting: null, headcount: 4 };
    const graph = unitsGraph(units, { plant: summary });
    expect(graph.nodes.map(item => item.id)).toEqual(units.map(item => item.id));
    expect(graph.nodes.find(item => item.id === 'plant')).toMatchObject({ label: 'Fábrica Manaus', data: { summary } });
    expect(graph.nodes.find(item => item.id === 'quality')!.data.summary).toBeUndefined();
    expect(graph.edges.every(edge => edge.style === 'solid')).toBe(true);
    expect(graph.edges).toHaveLength(units.length - 1);
    expect(graph.edges).toContainEqual({ id: 'plant>quality', source: 'plant', target: 'quality', style: 'solid' });
  });

  it('draws a tree read below the top (a parent not in the list) without an edge to it', () => {
    expect(unitsGraph(units.filter(item => item.id !== 'group'), undefined).edges.map(edge => edge.target)).not.toContain('operations');
  });

  it('opens with the branches below the top unit\'s sub-units folded, except the way to the selected unit', () => {
    expect(initiallyFolded(units, null)).toEqual(['operations', 'plant', 'corporate']);
    expect(initiallyFolded(units, 'quality')).toEqual(['corporate']);
    expect(initiallyFolded(units.filter(item => item.id !== 'group'), null)).toEqual(['plant']);
    expect(initiallyFolded([], null)).toEqual([]);
  });

  it('makes one tick per date the tree changes on', () => {
    expect(changeTicks([{ on: '2026-01-15', opens: 0, changes: 2, closes: 1 }], change => `${change.changes + change.closes}`)).toEqual([{ date: '2026-01-15', label: '3' }]);
  });

  it('refuses before the move form opens: onto itself, under its own sub-units, or where it already is', () => {
    expect(moveRefusal(units, 'plant', 'plant')).toBe('itself');
    expect(moveRefusal(units, 'operations', 'quality')).toBe('inside');
    expect(moveRefusal(units, 'plant', 'operations')).toBe('same_parent');
    expect(moveRefusal(units, 'quality', 'corporate')).toBeNull();
    expect(moveRefusal(units, 'nobody', 'corporate')).toBeNull();
  });

  it('opens the move form on the date read, never in the past', () => {
    expect(moveDate('2027-03-01', '2026-11-14')).toBe('2027-03-01');
    expect(moveDate('2025-03-01', '2026-11-14')).toBe('2026-11-14');
    expect(moveDate('2026-11-14', '2026-11-14')).toBe('2026-11-14');
  });
});

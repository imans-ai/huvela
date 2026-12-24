/**
 * The Journey engine screens' pure helpers (`app/areas/journeys/engine/shapes.ts`): the board's
 * sections by kind and Phase, the phase track, the day ruler, lanes by owner, and the editor's
 * changes to a draft (keys, moving and removing items, offsets on the ruler).
 */
import { describe, expect, it } from 'vitest';
import {
  boardSections, emptyDefinition, itemsByLane, keyFrom, moveItem, newItem, offsetOf, phaseStates, removeItem, rulerOf,
} from '../../app/areas/journeys/engine/shapes';
import type { Board, JourneyCard, JourneyItem, TemplateDefinition, TemplateItem } from '../../app/areas/journeys/engine/types';

const card = (id: string, kind: JourneyCard['kind'], phase: string | null): JourneyCard => ({
  id, kind, state: 'open', personId: `p-${id}`, personName: id, relationshipId: `r-${id}`, legalEntityId: 'le', templateName: null, referenceDate: '2026-11-23',
  phase: phase ? { key: phase, title: phase } : null, progress: { done: 0, total: 1, overdue: 0 }, overdueByRole: [], needsTemplate: false, unresolved: 0, link: `/huvela/journeys/${id}`,
});

const item = (key: string, phase: string, values: Partial<JourneyItem> = {}): JourneyItem => ({
  key, title: key, titleKey: null, phase, class: 'operational', required: true, origin: 'template', applicability: 'included', waiver: 'any', taskId: `t-${key}`,
  taskState: 'open', dueOn: null, originalDueOn: null, overdue: false, owners: [], ownerRole: null, dependsOn: [], actionKey: null, actionStatus: null, reversalOutcome: null,
  waiverReasonClass: null, waiverNote: null, aboutItem: null, followUpOn: null, mine: false, link: `/huvela/tasks/t-${key}`, ...values,
});

const templateItem = (key: string, phase: string, values: Partial<TemplateItem> = {}): TemplateItem => ({
  key, title: key, phase, class: 'operational', required: true, owner: { kind: 'line_manager', level: 1 }, due: null, dependsOn: [], conditions: [], completion: { kind: 'confirmation' }, ...values,
});

describe('the board', () => {
  it('groups cards by kind, then in columns by Phase, and narrows to a worklist', () => {
    const board: Board = {
      cards: [card('a', 'onboarding', 'before_start'), card('b', 'onboarding', 'first_week'), card('c', 'onboarding', 'before_start'), card('d', 'offboarding', null)],
      worklists: { startingSoon: ['a'], leavingSoon: [], proposed: [], needsTemplate: [], unresolved: [] },
      today: '2026-11-14',
    };
    const sections = boardSections(board, null);
    expect(sections.map(section => [section.kind, section.columns.map(column => [column.phase?.key ?? null, column.cards.map(entry => entry.id)])])).toEqual([
      ['onboarding', [['before_start', ['a', 'c']], ['first_week', ['b']]]],
      ['offboarding', [[null, ['d']]]],
    ]);
    expect(boardSections(board, 'startingSoon').flatMap(section => section.columns.flatMap(column => column.cards.map(entry => entry.id)))).toEqual(['a']);
  });
});

describe('a Journey', () => {
  it('marks Phases done, current or waiting by their open Tasks', () => {
    const view = {
      phases: [{ key: 'one', title: 'One' }, { key: 'two', title: 'Two' }, { key: 'three', title: 'Three' }],
      items: [item('a', 'one', { taskState: 'done' }), item('b', 'two', { overdue: true }), item('c', 'three')],
    };
    expect(phaseStates(view).map(entry => [entry.phase.key, entry.state, entry.overdue])).toEqual([['one', 'done', 0], ['two', 'current', 1], ['three', 'waiting', 0]]);
  });

  it('draws the ruler from ten days before to ninety after the Reference Date, widened for late Tasks', () => {
    const view = { referenceDates: { start_date: '2026-11-23' }, primaryReference: 'start_date', items: [item('late', 'one', { dueOn: '2027-03-30' })] };
    expect(rulerOf(view)).toEqual({ from: '2026-11-13', to: '2027-03-31' });
    expect(rulerOf({ ...view, items: [] })).toEqual({ from: '2026-11-13', to: '2027-02-22' });
  });

  it('puts the Tasks of one Journey Role, or of the same owners, on one lane', () => {
    const lanes = itemsByLane([
      item('a', 'one', { ownerRole: 'buddy' }),
      item('b', 'one', { owners: [{ personId: 'm', name: 'Marta' }] }),
      item('c', 'two', { ownerRole: 'buddy' }),
    ]);
    expect(lanes.map(lane => [lane.lane, lane.items.map(entry => entry.key)])).toEqual([['role:buddy', ['a', 'c']], ['owners:m', ['b']]]);
  });
});

describe('the template editor', () => {
  const definition: TemplateDefinition = {
    phases: [{ key: 'one', title: 'One' }, { key: 'two', title: 'Two' }],
    items: [templateItem('a', 'one'), templateItem('b', 'one'), templateItem('c', 'two', { dependsOn: ['a'], due: { kind: 'after_item', item: 'a', offset: 2, unit: 'calendar' } })],
  };

  it('makes snake_case keys from titles, never in the Pack Block\'s prefix, and never twice', () => {
    expect(keyFrom('Conferir a habilitação', [])).toBe('conferir_a_habilitacao');
    expect(keyFrom('Pack check', [])).toBe('own_pack_check');
    expect(keyFrom('a', ['a', 'a_2'])).toBe('a_3');
    expect(keyFrom('30 dias', [])).toBe('item_30_dias');
    expect(newItem(definition, 'two', 'Novo')).toMatchObject({ key: 'novo', phase: 'two', owner: { kind: 'line_manager', level: 1 } });
  });

  it('moves an item to another Phase or within one, and removes one with the references to it', () => {
    expect(moveItem(definition, 'b', 'two', 0).items.map(entry => [entry.key, entry.phase])).toEqual([['a', 'one'], ['b', 'two'], ['c', 'two']]);
    expect(moveItem(definition, 'a', 'one', 2).items.map(entry => entry.key)).toEqual(['b', 'a', 'c']);
    const removed = removeItem(definition, 'a');
    expect(removed.items.find(entry => entry.key === 'c')).toMatchObject({ dependsOn: [], due: null });
  });

  it('places an item on the ruler by its offset from the primary Reference Date', () => {
    expect(offsetOf(templateItem('x', 'one', { due: { kind: 'reference', reference: 'start_date', offset: 3, unit: 'business', direction: 'before' } }), 'start_date')).toBe(-3);
    expect(offsetOf(templateItem('x', 'one', { due: { kind: 'reference', reference: 'case_opened', offset: 3, unit: 'calendar', direction: 'after' } }), 'start_date')).toBeNull();
    expect(emptyDefinition('Primeiros passos')).toEqual({ phases: [{ key: 'phase_1', title: 'Primeiros passos' }], items: [] });
  });
});

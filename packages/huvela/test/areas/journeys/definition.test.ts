import { describe, expect, it } from 'vitest';
import { definitionProblems, selectionProblems } from '../../../server/areas/journeys/engine/definition';
import type { TemplateDefinition, TemplateItem } from '../../../server/areas/journeys/engine/domain/model';

const item = (key: string, overrides: Partial<TemplateItem> = {}): TemplateItem => ({
  key,
  title: key,
  phase: 'first_week',
  class: 'operational',
  required: true,
  owner: { kind: 'role', role: 'buddy' },
  due: { kind: 'reference', reference: 'start_date', offset: 1, unit: 'business', direction: 'after' },
  dependsOn: [],
  conditions: [],
  completion: { kind: 'confirmation' },
  ...overrides,
});

const definition = (items: TemplateItem[]): TemplateDefinition => ({ phases: [{ key: 'first_week', title: 'Primeira semana' }], items });

const CATALOGUE: Record<string, { statutory: boolean }> = {
  'assets.provide_equipment': { statutory: false },
  'payroll.admission_filing': { statutory: true },
};
const rules = (value: TemplateDefinition, kind: 'onboarding' | 'offboarding' = 'onboarding') =>
  definitionProblems(value, { kind, actions: key => CATALOGUE[key] ?? null }).map(problem => problem.rule);

describe('definitionProblems', () => {
  it('accepts a well-formed definition', () => {
    expect(rules(definition([item('welcome'), item('equipment', { completion: { kind: 'action', action: 'assets.provide_equipment', params: {} }, dependsOn: ['welcome'] })]))).toEqual([]);
  });

  it('refuses empty phases and items, bad and duplicate keys, the pack prefix and missing titles', () => {
    expect(rules({ phases: [], items: [] })).toEqual(['phases_required', 'items_required']);
    expect(rules(definition([item('Welcome'), item('ok'), item('ok'), item('pack_notice'), item('untitled', { title: ' ' })])))
      .toEqual(['item_key', 'item_duplicate_key', 'item_key', 'item_title']);
  });

  it('refuses an unknown Phase, owner, Reference Date of another kind and offsets that are not whole', () => {
    expect(rules(definition([
      item('a', { phase: 'later' }),
      item('b', { owner: { kind: 'line_manager', level: 9 } }),
      item('c', { due: { kind: 'reference', reference: 'last_day_worked', offset: 1, unit: 'calendar', direction: 'before' } }),
      item('d', { due: { kind: 'reference', reference: 'start_date', offset: 1.5, unit: 'calendar', direction: 'before' } }),
      item('e', { due: { kind: 'after_item', item: 'nothing', offset: 1, unit: 'calendar' } }),
    ]))).toEqual(['item_phase', 'owner_level', 'due_reference', 'due_offset', 'due_unknown_item']);
    expect(rules(definition([item('c', { due: { kind: 'reference', reference: 'last_day_worked', offset: 1, unit: 'calendar', direction: 'before' } })]), 'offboarding')).toEqual([]);
  });

  it('refuses unknown and circular dependencies', () => {
    expect(rules(definition([item('a', { dependsOn: ['a'] }), item('b', { dependsOn: ['zz'] })]))).toEqual(['depends_on_itself', 'unknown_dependency']);
    expect(rules(definition([item('a', { dependsOn: ['b'] }), item('b', { due: { kind: 'after_item', item: 'a', offset: 0, unit: 'calendar' } })]))).toEqual(['circular_dependency']);
  });

  it('refuses an action outside the catalogue and a statutory action on an Operational Item', () => {
    expect(rules(definition([
      item('a', { completion: { kind: 'action', action: 'made.up', params: {} } }),
      item('b', { completion: { kind: 'action', action: 'payroll.admission_filing', params: {} } }),
      item('c', { completion: { kind: 'document', documentType: ' ' } }),
    ]))).toEqual(['action_unknown', 'action_statutory', 'completion_document_type']);
  });

  it('refuses a Statutory Item held back by an Operational one', () => {
    expect(rules(definition([
      item('kit'),
      item('filing', { class: 'statutory', dependsOn: ['kit'] }),
      item('exam', { class: 'statutory', due: { kind: 'after_item', item: 'kit', offset: 1, unit: 'calendar' } }),
    ]))).toEqual(['statutory_waits_on_operational', 'statutory_waits_on_operational']);
  });

  it('refuses conditions outside the closed predicate vocabulary', () => {
    expect(rules(definition([item('a', { conditions: [{ kind: 'age', values: ['30'] } as never] })]))).toEqual(['item_conditions']);
  });
});

describe('selectionProblems', () => {
  it('accepts the closed predicates and an empty catch-all, and refuses anything else', () => {
    expect(selectionProblems([])).toEqual([]);
    expect(selectionProblems([{ kind: 'relationship_kind', values: ['employee'] }])).toEqual([]);
    expect(selectionProblems([{ kind: 'nationality', values: ['BR'] }]).length).toBeGreaterThan(0);
  });
});

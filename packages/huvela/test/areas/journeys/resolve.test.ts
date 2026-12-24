import { describe, expect, it } from 'vitest';
import type { PackBlock, TemplateDefinition, TemplateItem } from '../../../server/areas/journeys/engine/domain/model';
import { composeItems, conditionsTruth, selectTemplate } from '../../../server/areas/journeys/engine/resolve';
import type { Id } from '../../../server/kernel/ids';
import type { RelationshipFacts } from '../../../server/kernel/people-port';
import { LocalDate } from '../../../server/kernel/time';

const ON = LocalDate.parse('2026-12-01');
const id = (n: number) => `00000000-0000-7000-8000-${String(n).padStart(12, '0')}` as Id;
const MANAUS = id(1);
const SAO_PAULO = id(2);
const FORKLIFT = id(3);
const OPERATOR = id(4);

const facts = (overrides: Partial<RelationshipFacts> = {}): RelationshipFacts => ({
  relationshipId: id(10),
  personId: id(11),
  on: ON,
  legalEntityId: id(12),
  kind: 'employee',
  start: ON,
  end: null,
  serviceFrom: ON,
  establishmentId: MANAUS,
  workLocationId: null,
  arrangement: 'on_site',
  unitId: id(13),
  unitLine: [id(13)],
  jobId: OPERATOR,
  workerCategory: '101',
  managesPeople: false,
  ...overrides,
});

const item = (key: string, overrides: Partial<TemplateItem> = {}): TemplateItem => ({
  key,
  title: key,
  phase: 'first_week',
  class: 'operational',
  required: true,
  owner: { kind: 'line_manager', level: 1 },
  due: { kind: 'reference', reference: 'start_date', offset: 0, unit: 'calendar', direction: 'after' },
  dependsOn: [],
  conditions: [],
  completion: { kind: 'confirmation' },
  ...overrides,
});

const manaus: TemplateDefinition = {
  phases: [{ key: 'before_start', title: 'Antes do início' }, { key: 'first_week', title: 'Primeira semana' }],
  items: [
    item('welcome', { phase: 'before_start' }),
    item('forklift_training', { conditions: [{ kind: 'job', values: [FORKLIFT] }], class: 'statutory', completion: { kind: 'action', action: 'learning.required_training', params: {} } }),
    item('forklift_badge', { dependsOn: ['forklift_training'] }),
    item('buddy_chat', { due: { kind: 'after_item', item: 'forklift_training', offset: 2, unit: 'calendar' } }),
  ],
};

const block: PackBlock = {
  phases: [{ key: 'statutory', title: '', titleKey: 'huvela.pack.statutory' }],
  items: [{ ...item('pack_admission_notice', { phase: 'statutory', class: 'statutory' }), waiver: 'held_outside' }],
};

describe('conditionsTruth', () => {
  it('is yes when every predicate holds, no when one fails, unknown when none fails and a fact is unknown', () => {
    expect(conditionsTruth([{ kind: 'establishment', values: [MANAUS] }], facts(), ON).truth).toBe('yes');
    expect(conditionsTruth([{ kind: 'establishment', values: [SAO_PAULO] }], facts(), ON)).toMatchObject({ truth: 'no', failed: ['establishment'] });
    expect(conditionsTruth([{ kind: 'job', values: [FORKLIFT] }], facts({ jobId: 'unknown' }), ON)).toMatchObject({ truth: 'unknown', unknown: ['job'] });
    expect(conditionsTruth([{ kind: 'job', values: [FORKLIFT] }, { kind: 'establishment', values: [SAO_PAULO] }], facts({ jobId: 'unknown' }), ON).truth).toBe('no');
    expect(conditionsTruth([], facts(), ON).truth).toBe('yes');
  });

  it('reads every predicate as unknown when the relationship has no facts on the date (a draft)', () => {
    expect(conditionsTruth([{ kind: 'relationship_kind', values: ['employee'] }], null, ON).truth).toBe('unknown');
    expect(conditionsTruth([], null, ON).truth).toBe('yes');
  });
});

describe('selectTemplate', () => {
  const candidates = [
    { templateId: id(20), versionId: id(21), name: 'Catch-all', selection: [], catchAll: true },
    { templateId: id(22), versionId: id(23), name: 'São Paulo', selection: [{ kind: 'establishment' as const, values: [SAO_PAULO] }], catchAll: false },
    { templateId: id(24), versionId: id(25), name: 'Manaus', selection: [{ kind: 'establishment' as const, values: [MANAUS] }], catchAll: false },
    { templateId: id(26), versionId: id(27), name: 'Manaus too', selection: [{ kind: 'establishment' as const, values: [MANAUS] }], catchAll: false },
  ];

  it('picks the first matching template in order, the catch-all last, and explains each', () => {
    const selected = selectTemplate(candidates, facts(), ON);
    expect(selected.chosen?.name).toBe('Manaus');
    expect(selected.explanations.map(entry => [entry.name, entry.outcome])).toEqual([
      ['São Paulo', 'not_matched'], ['Manaus', 'selected'], ['Manaus too', 'not_tried'], ['Catch-all', 'not_tried'],
    ]);
    expect(selected.explanations[0]!.failed).toEqual(['establishment']);
  });

  it('falls to the catch-all when a selection reads an unknown fact, and to nothing when there is none', () => {
    const unknown = selectTemplate(candidates, facts({ establishmentId: 'unknown' }), ON);
    expect(unknown.chosen?.name).toBe('Catch-all');
    expect(unknown.explanations.filter(entry => entry.outcome === 'unresolved').map(entry => entry.name)).toEqual(['São Paulo', 'Manaus', 'Manaus too']);
    expect(selectTemplate(candidates.slice(1), facts({ establishmentId: SAO_PAULO, workLocationId: null }), ON).chosen?.name).toBe('São Paulo');
    expect(selectTemplate([], facts(), ON).chosen).toBeNull();
  });
});

describe('composeItems', () => {
  const compose = (relationship: RelationshipFacts | null, options: { references?: string[]; provided?: string[] } = {}) => composeItems({
    block,
    template: manaus,
    facts: relationship,
    on: ON,
    references: options.references ?? ['start_date'],
    provided: action => (options.provided ?? ['learning.required_training']).includes(action),
  });

  it('keeps the Pack Block first, the template items whose conditions hold, and explains the rest', () => {
    const composed = compose(facts({ jobId: FORKLIFT }));
    expect(composed.items.map(entry => [entry.key, entry.origin])).toEqual([
      ['pack_admission_notice', 'pack'], ['welcome', 'template'], ['forklift_training', 'template'], ['forklift_badge', 'template'], ['buddy_chat', 'template'],
    ]);
    expect(composed.items[0]).toMatchObject({ waiver: 'held_outside', applicability: 'included' });
    expect(composed.phases.map(phase => phase.key)).toEqual(['before_start', 'first_week', 'statutory']);
    expect(composed.explanations.find(entry => entry.key === 'pack_admission_notice')?.reasons).toEqual(['pack_block']);
  });

  it('leaves out an item whose condition fails, with the items that wait on it freed and their due rule dropped', () => {
    const composed = compose(facts());
    expect(composed.items.map(entry => entry.key)).toEqual(['pack_admission_notice', 'welcome', 'forklift_badge', 'buddy_chat']);
    expect(composed.explanations.find(entry => entry.key === 'forklift_training')).toMatchObject({ outcome: 'excluded', reasons: ['template', 'condition_failed'], predicates: ['job'] });
    const badge = composed.items.find(entry => entry.key === 'forklift_badge')!;
    expect(badge.dependsOn).toEqual([]);
    expect(composed.explanations.find(entry => entry.key === 'forklift_badge')?.reasons).toContain('dependency_excluded');
    expect(composed.items.find(entry => entry.key === 'buddy_chat')?.due).toBeNull();
    expect(composed.explanations.find(entry => entry.key === 'buddy_chat')?.reasons).toContain('due_item_excluded');
  });

  it('includes an item whose condition reads an unknown fact, flagged unresolved', () => {
    const composed = compose(facts({ jobId: 'unknown' }));
    expect(composed.items.find(entry => entry.key === 'forklift_training')).toMatchObject({ applicability: 'unresolved' });
    expect(composed.explanations.find(entry => entry.key === 'forklift_training')).toMatchObject({ outcome: 'unresolved', predicates: ['job'] });
  });

  it('drops a due rule on a Reference Date the Journey lacks and turns an action nobody provides into a confirmation', () => {
    const composed = compose(facts({ jobId: FORKLIFT }), { references: ['case_opened'], provided: [] });
    expect(composed.items.find(entry => entry.key === 'welcome')?.due).toBeNull();
    expect(composed.explanations.find(entry => entry.key === 'welcome')?.reasons).toContain('reference_missing');
    expect(composed.items.find(entry => entry.key === 'forklift_training')).toMatchObject({ actionSupported: false });
    expect(composed.explanations.find(entry => entry.key === 'forklift_training')?.reasons).toContain('action_unsupported');
  });

  it('applies the Pack Block alone when no template was chosen', () => {
    const composed = composeItems({ block, template: null, facts: facts(), on: ON, references: ['start_date'], provided: () => true });
    expect(composed.items.map(entry => entry.key)).toEqual(['pack_admission_notice']);
    expect(composed.phases.map(phase => phase.key)).toEqual(['statutory']);
  });
});

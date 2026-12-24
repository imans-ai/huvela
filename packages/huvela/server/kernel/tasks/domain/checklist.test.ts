import { describe, expect, it } from 'vitest';
import type { DeadlineRule } from '../../calendar';
import type { Id } from '../../ids';
import { Instant, LocalDate, TimeZone } from '../../time';
import {
  type Owner, type OwnerRule, type TaskTemplateDefinition, calendarDaysDue, checkTemplate, dependencyOrder, distinctOwners, evidenceProblem, isOverdue,
  dueAnchorOf, dueItemOf, overdueFrom, planChecklist, resolveDue, waitingOn,
} from './checklist';

const ANCHOR = LocalDate.parse('2026-11-16');
const after = (amount: number): DeadlineRule => ({ kind: 'relative', amount, unit: 'calendar_days', direction: 'after' });
const before = (amount: number): DeadlineRule => ({ kind: 'relative', amount, unit: 'calendar_days', direction: 'before' });
const person = (id: string): Owner => ({ personId: id as Id, userId: null });

const onboarding: TaskTemplateDefinition = {
  items: [
    { key: 'equipment', title: 'Prepare the equipment', owner: { kind: 'line_manager', level: 1 }, due: before(2), evidence: { kind: 'confirmation' } },
    { key: 'documents', title: 'Send the documents', owner: { kind: 'participant', role: 'newcomer' }, due: after(3), evidence: { kind: 'document', documentType: 'id_card' } },
    { key: 'welcome', title: 'Welcome meeting', owner: { kind: 'unit_head' }, due: after(1), evidence: { kind: 'none' }, dependsOn: ['equipment'] },
    { key: 'review', title: 'Check the documents', owner: { kind: 'profile_holders', profile: 'hr_generalist' }, due: after(5), evidence: { kind: 'confirmation' }, dependsOn: ['documents', 'welcome'] },
  ],
  fallback: { kind: 'profile_holders', profile: 'administrator' },
};

describe('templates', () => {
  it('accept a well-formed template', () => {
    expect(checkTemplate(onboarding)).toEqual([]);
  });

  it('refuse bad keys, missing titles, unknown and circular dependencies, and bad owner rules', () => {
    const problems = checkTemplate({
      items: [
        { key: 'Bad key', title: 'x', owner: { kind: 'line_manager', level: 0 }, evidence: { kind: 'none' } },
        { key: 'a', title: ' ', owner: { kind: 'participant', role: 'New comer' }, evidence: { kind: 'document', documentType: '' } },
        { key: 'a', title: 'again', owner: { kind: 'unit_head' }, evidence: { kind: 'none' }, dependsOn: ['ghost', 'a'] },
      ],
      fallback: { kind: 'profile_holders', profile: '' },
    }).map(problem => problem.rule);
    expect(problems).toEqual(expect.arrayContaining([
      'item.key', 'owner.level', 'item.title_required', 'owner.role', 'evidence.document_type_required', 'item.duplicate_key', 'item.unknown_dependency',
      'item.depends_on_itself', 'owner.profile_required',
    ]));
    const circle = checkTemplate({
      items: [
        { key: 'a', title: 'A', owner: { kind: 'unit_head' }, evidence: { kind: 'none' }, dependsOn: ['b'] },
        { key: 'b', title: 'B', owner: { kind: 'unit_head' }, evidence: { kind: 'none' }, dependsOn: ['a'] },
      ],
      fallback: { kind: 'unit_head' },
    });
    expect(circle).toEqual([{ rule: 'circular_dependency', path: ['items'] }]);
    expect(checkTemplate({ items: [], fallback: { kind: 'unit_head' } })[0]?.rule).toBe('items_required');
  });
});

describe('dependency order', () => {
  it('puts every item after the items it waits for, keeping the template order otherwise', () => {
    expect(dependencyOrder([
      { key: 'review', dependsOn: ['documents', 'welcome'] },
      { key: 'welcome', dependsOn: ['equipment'] },
      { key: 'equipment' },
      { key: 'documents' },
    ])).toEqual(['documents', 'equipment', 'welcome', 'review']);
    expect(dependencyOrder(onboarding.items)).toEqual(['equipment', 'documents', 'welcome', 'review']);
    expect(dependencyOrder([{ key: 'a', dependsOn: ['b'] }, { key: 'b', dependsOn: ['a'] }])).toBeNull();
  });

  it('says what a Task still waits for', () => {
    const tasks = [{ itemKey: 'documents', state: 'done' as const }, { itemKey: 'welcome', state: 'open' as const }];
    expect(waitingOn({ dependsOn: ['documents', 'welcome'] }, tasks)).toEqual(['welcome']);
    expect(waitingOn({ dependsOn: ['documents'] }, tasks)).toEqual([]);
  });
});

describe('owners and deadlines from the anchor', () => {
  const rules = new Map<string, readonly Owner[]>([
    ['line_manager', [person('manager')]],
    ['participant', [person('newcomer'), { personId: 'newcomer' as Id, userId: 'user-newcomer' }]],
    ['unit_head', []],
    ['profile_holders:hr_generalist', [{ personId: null, userId: 'hr-1' }, { personId: null, userId: 'hr-1' }, { personId: 'hr' as Id, userId: 'hr-2' }, { personId: null, userId: 'hr-2' }]],
    ['profile_holders:administrator', [{ personId: null, userId: 'admin' }]],
  ]);
  const ownersOf = (rule: OwnerRule) => rules.get(rule.kind === 'profile_holders' ? `${rule.kind}:${rule.profile}` : rule.kind) ?? [];

  it('resolve each item to its rule, falling back to the template\'s holder, and count each deadline from the anchor', () => {
    const planned = planChecklist(onboarding, { anchor: ANCHOR, ownersOf, dueOf: calendarDaysDue });
    expect(planned.map(task => [task.key, task.ownedVia, task.dueOn])).toEqual([
      ['equipment', 'rule', '2026-11-14'],
      ['documents', 'rule', '2026-11-19'],
      ['welcome', 'fallback', '2026-11-17'],
      ['review', 'rule', '2026-11-21'],
    ]);
    expect(planned[1]!.owners).toEqual([{ personId: 'newcomer', userId: 'user-newcomer' }]);
    expect(planned[2]!.owners).toEqual([{ personId: null, userId: 'admin' }]);
    expect(planned[3]!.owners).toEqual([{ personId: 'hr', userId: 'hr-2' }, { personId: null, userId: 'hr-1' }]);
  });

  it('leave a Task with nobody when neither the rule nor the fallback resolves', () => {
    const planned = planChecklist({ ...onboarding, fallback: { kind: 'unit_head' } }, { anchor: ANCHOR, ownersOf, dueOf: () => null });
    expect(planned.find(task => task.key === 'welcome')).toMatchObject({ ownedVia: 'none', owners: [], dueOn: null });
  });

  it('count calendar days without a calendar only for an unshifted relative rule', () => {
    expect(calendarDaysDue(after(10), ANCHOR)).toBe('2026-11-26');
    expect(calendarDaysDue(before(16), ANCHOR)).toBe('2026-10-31');
    expect(calendarDaysDue({ kind: 'relative', amount: 2, unit: 'business_days', direction: 'after', dayKind: 'labour' }, ANCHOR)).toBeNull();
    expect(calendarDaysDue({ kind: 'relative', amount: 2, unit: 'calendar_days', direction: 'after', dayKind: 'labour', shift: 'later' }, ANCHOR)).toBeNull();
  });

  it('keep one owner per Person and per Host User', () => {
    expect(distinctOwners([person('a'), person('a'), { personId: 'a' as Id, userId: 'u-a' }, { personId: null, userId: 'u-a' }, { personId: null, userId: 'u-b' }]))
      .toEqual([{ personId: 'a', userId: 'u-a' }, { personId: null, userId: 'u-b' }]);
  });
});

describe('overdue at read time', () => {
  const sp = TimeZone.parse('America/Sao_Paulo');
  const open = { state: 'open' as const, dueOn: LocalDate.parse('2026-11-14') };

  it('is never the due day itself, and follows the Checklist\'s time zone', () => {
    // 01:30 UTC on the 15th is still the 14th in São Paulo (UTC-3).
    expect(isOverdue(open, Instant.parse('2026-11-15T01:30:00Z'), sp)).toBe(false);
    expect(isOverdue(open, Instant.parse('2026-11-15T01:30:00Z'), TimeZone.utc)).toBe(true);
    expect(isOverdue(open, Instant.parse('2026-11-15T03:00:00Z'), sp)).toBe(true);
    expect(isOverdue({ ...open, state: 'done' }, Instant.parse('2026-12-01T12:00:00Z'), sp)).toBe(false);
    expect(isOverdue({ state: 'open', dueOn: null }, Instant.parse('2026-12-01T12:00:00Z'), sp)).toBe(false);
  });

  it('starts at midnight after the due day, in the zone', () => {
    expect(overdueFrom(LocalDate.parse('2026-11-14'), sp)).toBe(Instant.parse('2026-11-15T03:00:00Z'));
  });
});

describe('evidence per kind', () => {
  it('needs nothing for none, and refuses evidence of another kind', () => {
    expect(evidenceProblem({ kind: 'none' }, null)).toBeNull();
    expect(evidenceProblem({ kind: 'none' }, { kind: 'confirmation', confirmed: true })).toBe('evidence_kind');
  });

  it('needs an explicit confirmation', () => {
    expect(evidenceProblem({ kind: 'confirmation' }, null)).toBe('evidence_required');
    expect(evidenceProblem({ kind: 'confirmation' }, { kind: 'confirmation', confirmed: false })).toBe('confirmation_required');
    expect(evidenceProblem({ kind: 'confirmation' }, { kind: 'confirmation', confirmed: true })).toBeNull();
  });

  it('needs exactly one reference for a Document, and a reference for a Questionnaire or an Acceptance', () => {
    const document = { kind: 'document', documentType: 'id_card' } as const;
    expect(evidenceProblem(document, { kind: 'document' })).toBe('evidence_reference_required');
    expect(evidenceProblem(document, { kind: 'document', documentId: 'd' as Id, requestId: 'r' as Id })).toBe('evidence_reference_required');
    expect(evidenceProblem(document, { kind: 'document', requestId: 'r' as Id })).toBeNull();
    expect(evidenceProblem(document, { kind: 'acceptance', requestId: 'r' as Id })).toBe('evidence_kind');
    expect(evidenceProblem({ kind: 'questionnaire' }, { kind: 'questionnaire', admissionId: 'a' as Id })).toBeNull();
    expect(evidenceProblem({ kind: 'acceptance' }, { kind: 'acceptance', requestId: '' as Id })).toBe('evidence_reference_required');
    expect(evidenceProblem({ kind: 'acceptance' }, { kind: 'none' })).toBe('evidence_required');
  });
});

describe('due rules that name an anchor or another item', () => {
  const owner = { kind: 'unit_head' } as const;
  const item = (key: string, due: TaskTemplateDefinition['items'][number]['due'], dependsOn: string[] = []) => ({ key, title: key, owner, due, evidence: { kind: 'none' } as const, dependsOn });
  const definition = (...items: ReturnType<typeof item>[]): TaskTemplateDefinition => ({ items, fallback: owner });

  it('reads the anchor or the item a rule counts from', () => {
    expect(dueAnchorOf(after(1))).toBe('anchor');
    expect(dueAnchorOf({ anchor: 'last_day', rule: after(1) })).toBe('last_day');
    expect(dueAnchorOf({ afterItem: 'a', rule: after(1) })).toBeNull();
    expect(dueItemOf({ afterItem: 'a', rule: after(1) })).toBe('a');
    expect(dueItemOf(after(1))).toBeNull();
    const days = { anchor: ANCHOR, last_day: LocalDate.parse('2026-12-18') };
    expect(resolveDue({ anchor: 'last_day', rule: before(1) }, days)).toEqual({ rule: before(1), anchor: days.last_day });
    expect(resolveDue({ afterItem: 'a', rule: after(1) }, days)).toBeNull();
    expect(resolveDue({ anchor: 'nope', rule: after(1) }, days)).toBeNull();
  });

  it('refuses an unknown anchor, an unknown item and an item due after itself', () => {
    const anchors = ['first_day'];
    expect(checkTemplate(definition(item('a', { anchor: 'first_day', rule: after(1) })), { anchors })).toEqual([]);
    expect(checkTemplate(definition(item('a', { anchor: 'nope', rule: after(1) })), { anchors })[0]).toMatchObject({ rule: 'item.unknown_anchor' });
    expect(checkTemplate(definition(item('a', { afterItem: 'ghost', rule: after(1) })), { anchors })[0]).toMatchObject({ rule: 'item.unknown_due_item' });
    expect(checkTemplate(definition(item('a', { afterItem: 'a', rule: after(1) })), { anchors })[0]).toMatchObject({ rule: 'item.due_after_itself' });
    expect(checkTemplate(definition(item('a', { kind: 'relative', amount: 1, unit: 'calendar_days', direction: 'after' }))).map(problem => problem.rule)).toEqual([]);
  });

  it('puts an item after the item its due rule counts from, and refuses a circle through due rules', () => {
    const order = dependencyOrder([item('late', { afterItem: 'early', rule: after(2) }), item('early', null)]);
    expect(order).toEqual(['early', 'late']);
    expect(dependencyOrder([item('a', { afterItem: 'b', rule: after(1) }), item('b', { afterItem: 'a', rule: after(1) })])).toBeNull();
  });

  it('refuses a record evidence whose kind is not module.name', () => {
    const bad = definition({ ...item('a', null), evidence: { kind: 'record', recordKind: 'Delivery' } });
    expect(checkTemplate(bad)[0]).toMatchObject({ rule: 'evidence.record_kind' });
  });
});

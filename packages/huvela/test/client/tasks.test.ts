/**
 * The pure part of the tasks screens: titles from copy keys, owners and rules in words, the evidence
 * a form sends, deadlines of a template item, progress and the badge of a Task.
 */
import { describe, expect, it } from 'vitest';
import {
  type TaskSummary, dueRuleText, evidenceToSend, ownerRuleText, ownersText, progressPercent, taskBadge, taskTitle, templateName,
} from '../../app/kernel/tasks/forms';

const t = (key: string, params?: Record<string, unknown>) => (params ? `${key} ${JSON.stringify(params)}` : key);

describe('tasks screens', () => {
  it('names Tasks and templates from their copy key when they come from code', () => {
    expect(taskTitle({ title: 'Review', titleKey: 'huvela.tasks.builtin.break_glass_review.review' }, t)).toBe('huvela.tasks.builtin.break_glass_review.review');
    expect(taskTitle({ title: 'Reservar notebook', titleKey: null }, t)).toBe('Reservar notebook');
    expect(templateName({ templateName: 'Integração', templateNameKey: null }, t)).toBe('Integração');
    expect(templateName({ name: 'x', nameKey: 'huvela.tasks.builtin.break_glass_review.name' }, t)).toBe('huvela.tasks.builtin.break_glass_review.name');
  });

  it('says who does a Task: names first, else the rule, else nobody yet', () => {
    const rule = { kind: 'profile_holders', profile: 'hr_generalist' } as const;
    expect(ownersText({ owners: [{ personId: 'p', userId: null, name: 'Helena' }], ownerRule: rule, ownedVia: 'rule' }, t)).toBe('Helena');
    expect(ownersText({ owners: [{ personId: null, userId: 'u', name: null }], ownerRule: rule, ownedVia: 'rule' }, t, { profile: () => 'HR generalist' }))
      .toBe('huvela.tasks.owner_rules.profile_holders {"profile":"HR generalist"}');
    expect(ownersText({ owners: [{ personId: null, userId: 'u', name: null }], ownerRule: rule, ownedVia: 'fallback' }, t)).toBe('huvela.tasks.owners.fallback');
    expect(ownersText({ owners: [], ownerRule: rule, ownedVia: 'none' }, t)).toBe('huvela.tasks.owners.nobody');
    expect(ownerRuleText({ kind: 'line_manager', level: 2 }, t)).toBe('huvela.tasks.owner_rules.line_manager {"level":2}');
    expect(ownerRuleText({ kind: 'participant', role: 'newcomer' }, t, { role: role => `role:${role}` })).toBe('role:newcomer');
  });

  it('sends the evidence the form holds, nothing when the area linked it, and waits for an incomplete form', () => {
    const empty = { confirmed: false, note: '', documentId: null };
    expect(evidenceToSend({ kind: 'none' }, empty, false)).toBeNull();
    expect(evidenceToSend({ kind: 'confirmation' }, empty, false)).toBeUndefined();
    expect(evidenceToSend({ kind: 'confirmation' }, { ...empty, confirmed: true, note: ' ok ' }, false)).toEqual({ kind: 'confirmation', confirmed: true, note: 'ok' });
    expect(evidenceToSend({ kind: 'document', documentType: 'id_card' }, { ...empty, documentId: 'd1' }, false)).toEqual({ kind: 'document', documentId: 'd1' });
    expect(evidenceToSend({ kind: 'acceptance' }, empty, true)).toBeNull();
    expect(evidenceToSend({ kind: 'acceptance' }, empty, false)).toBeUndefined();
  });

  it('puts deadlines, progress and badges into words and colours', () => {
    expect(dueRuleText({ kind: 'relative', amount: 3, unit: 'business_days', direction: 'before' }, t)).toBe('huvela.tasks.due_rules.business_days_before {"count":3}');
    expect(dueRuleText({ kind: 'relative', amount: 0, unit: 'calendar_days', direction: 'after' }, t)).toBe('huvela.tasks.due_rules.on_anchor');
    expect(dueRuleText({ kind: 'day_of_month' }, t)).toBe('huvela.tasks.due_rules.calendar_rule');
    expect(dueRuleText(null, t)).toBe('huvela.tasks.due_rules.none');
    expect(progressPercent({ done: 1, total: 3 })).toBe(33);
    expect(progressPercent({ done: 0, total: 0 })).toBe(0);
    const open: Pick<TaskSummary, 'state' | 'overdue' | 'waitingOn'> = { state: 'open', overdue: false, waitingOn: [] };
    expect(taskBadge({ ...open, overdue: true })).toEqual({ key: 'overdue', color: 'error' });
    expect(taskBadge({ ...open, waitingOn: ['a'] })).toEqual({ key: 'waiting', color: 'neutral' });
    expect(taskBadge({ ...open, state: 'done' })).toEqual({ key: 'done', color: 'success' });
  });
});

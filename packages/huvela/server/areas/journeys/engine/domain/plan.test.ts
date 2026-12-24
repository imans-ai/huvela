import { describe, expect, it } from 'vitest';
import { LocalDate } from '../../../../kernel/time';
import { checkDateChange, classifyMoves, needsReversalTask, reversalPlan, taskItemOf } from './plan';
import type { ResolvedItem } from '../resolve';

const day = (text: string) => LocalDate.parse(text);

const resolved = (overrides: Partial<ResolvedItem> = {}): ResolvedItem => ({
  key: 'equipment',
  title: 'Separar equipamento',
  phase: 'before_start',
  class: 'operational',
  required: true,
  owner: { kind: 'role', role: 'buddy' },
  due: { kind: 'reference', reference: 'start_date', offset: 3, unit: 'business', direction: 'before' },
  dependsOn: ['welcome'],
  conditions: [],
  completion: { kind: 'action', action: 'assets.provide_equipment', params: {} },
  origin: 'template',
  waiver: 'any',
  applicability: 'included',
  actionSupported: true,
  ...overrides,
});

describe('taskItemOf', () => {
  it('turns a role into a participant, a due rule into a named anchor and an action into record evidence', () => {
    expect(taskItemOf(resolved())).toEqual({
      key: 'equipment',
      title: 'Separar equipamento',
      titleKey: null,
      description: null,
      owner: { kind: 'participant', role: 'buddy' },
      due: { anchor: 'start_date', rule: { kind: 'relative', amount: 3, direction: 'before', unit: 'business_days', dayKind: 'labour' } },
      evidence: { kind: 'record', recordKind: 'assets.provide_equipment' },
      dependsOn: ['welcome'],
    });
  });

  it('counts after another item in calendar days, and completes an unprovided action by confirmation', () => {
    const task = taskItemOf(resolved({ due: { kind: 'after_item', item: 'welcome', offset: 2, unit: 'calendar' }, actionSupported: false }));
    expect(task.due).toEqual({ afterItem: 'welcome', rule: { kind: 'relative', amount: 2, direction: 'after', unit: 'calendar_days' } });
    expect(task.evidence).toEqual({ kind: 'confirmation' });
  });
});

describe('checkDateChange', () => {
  const current = { start_date: day('2026-12-01'), case_opened: day('2026-11-10') };

  it('returns the dates after the change and the names that changed', () => {
    expect(checkDateChange('onboarding', current, { start_date: day('2026-12-08'), case_opened: day('2026-11-10') }))
      .toEqual({ dates: { start_date: '2026-12-08', case_opened: '2026-11-10' }, changed: ['start_date'] });
  });

  it('refuses a name of another kind, a date the Journey lacks and a change that changes nothing', () => {
    expect(checkDateChange('onboarding', current, { last_day_worked: day('2026-12-08') })).toEqual({ problem: 'unknown_reference', reference: 'last_day_worked' });
    expect(checkDateChange('onboarding', { start_date: day('2026-12-01') }, { case_opened: day('2026-11-01') })).toEqual({ problem: 'reference_not_set', reference: 'case_opened' });
    expect(checkDateChange('onboarding', current, { start_date: day('2026-12-01') })).toEqual({ problem: 'nothing_changes' });
  });
});

describe('classifyMoves', () => {
  it('lists statutory moves first and keeps a deadline missed before the move visible', () => {
    const moves = classifyMoves(
      [
        { key: 'kit', from: day('2026-11-20'), to: day('2026-11-27') },
        { key: 'notice', from: day('2026-11-10'), to: day('2026-11-30') },
        { key: 'exam', from: day('2026-11-20'), to: day('2026-11-12') },
      ],
      [{ key: 'kit', class: 'operational' }, { key: 'notice', class: 'statutory' }, { key: 'exam', class: 'statutory' }],
      day('2026-11-14'),
    );
    expect(moves.map(move => [move.key, move.class, move.alreadyMissed, move.missedAfter])).toEqual([
      ['notice', 'statutory', true, false],
      ['exam', 'statutory', false, true],
      ['kit', 'operational', false, false],
    ]);
  });
});

describe('reversalPlan', () => {
  it('cancels open Tasks, asks started actions to reverse and sends done manual items to review', () => {
    const plan = reversalPlan([
      { key: 'welcome', state: 'done', origin: 'template', actionKey: null, actionRef: null },
      { key: 'equipment', state: 'done', origin: 'template', actionKey: 'assets.provide_equipment', actionRef: 'j:equipment' },
      { key: 'access', state: 'open', origin: 'template', actionKey: 'assets.provide_work_access', actionRef: 'j:access' },
      { key: 'brief', state: 'open', origin: 'template', actionKey: null, actionRef: null },
      { key: 'skipped', state: 'waived', origin: 'template', actionKey: null, actionRef: null },
      { key: 'reversal_equipment', state: 'open', origin: 'reversal', actionKey: null, actionRef: null },
    ]);
    expect(plan).toEqual({
      cancel: ['access', 'brief'],
      reverse: [{ key: 'equipment', actionKey: 'assets.provide_equipment', ref: 'j:equipment' }, { key: 'access', actionKey: 'assets.provide_work_access', ref: 'j:access' }],
      review: ['welcome'],
    });
  });

  it('leaves work for a person only when the owner needs one or HR reviews', () => {
    expect(['reversed', 'needs_human', 'nothing_to_reverse', 'review'].map(outcome => needsReversalTask(outcome as never))).toEqual([false, true, false, true]);
  });
});

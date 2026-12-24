/**
 * The Action Plan screens' pure helpers (`app/kernel/action-plans/types.ts`): the badge an action
 * shows, the colours and icons of states and Plan Update statuses (never colour alone), and the
 * share of actions done.
 */
import { describe, expect, it } from 'vitest';
import { UPDATE_STATUSES, actionBadge, planStateColor, progressPercent, updateStatusColor, updateStatusIcon } from '../../app/kernel/action-plans/types';

describe('actionBadge', () => {
  it('says done and dropped first, then overdue, then a Task its owner did, then open', () => {
    expect(actionBadge({ state: 'done', overdue: true, taskDone: true }).key).toBe('done');
    expect(actionBadge({ state: 'dropped', overdue: true, taskDone: false }).key).toBe('dropped');
    expect(actionBadge({ state: 'open', overdue: true, taskDone: true })).toMatchObject({ key: 'overdue', color: 'error' });
    expect(actionBadge({ state: 'open', overdue: false, taskDone: true }).key).toBe('task_done');
    expect(actionBadge({ state: 'open', overdue: false, taskDone: false }).key).toBe('open');
  });
});

describe('colours and icons', () => {
  it('gives each Plan Update status its own colour and its own icon', () => {
    expect(new Set(UPDATE_STATUSES.map(updateStatusColor)).size).toBe(3);
    expect(new Set(UPDATE_STATUSES.map(updateStatusIcon)).size).toBe(3);
  });

  it('marks an active plan as info and a completed one as success, others neutral', () => {
    expect(planStateColor('active')).toBe('info');
    expect(planStateColor('completed')).toBe('success');
    expect(planStateColor('not_pursued')).toBe('neutral');
    expect(planStateColor('verified')).toBe('neutral');
  });
});

describe('progressPercent', () => {
  it('counts done among the actions not dropped, and is null with none or for a summary', () => {
    expect(progressPercent({ open: 1, overdue: 0, done: 3, dropped: 4 })).toBe(75);
    expect(progressPercent({ open: 0, overdue: 0, done: 0, dropped: 2 })).toBeNull();
    expect(progressPercent(null)).toBeNull();
  });
});

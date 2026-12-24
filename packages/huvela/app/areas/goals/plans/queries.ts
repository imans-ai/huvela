/**
 * The reads and writes of the goal screens. Exported by the group's client entry (`./index.ts`);
 * the components of this folder import them from here.
 */
import { type MaybeRefOrGetter, toValue } from 'vue';
import { type HuvelaCommand, type HuvelaQuery, useHuvelaCommand, useHuvelaQuery } from '../../../kernel/screens';
import type { DefinitionBody, DraftGoalBody, GoalCard, GoalDetail, MyGoals, Visibility } from './model';

const BASE = '/api/huvela/ui/goals';

/** The viewer's goals, those they take part in, and what they may draft for; one cycle when given. */
export function useMyGoals(cycleId: MaybeRefOrGetter<string | null> = null): HuvelaQuery<MyGoals> {
  return useHuvelaQuery<MyGoals>(`${BASE}/mine`, { query: () => ({ cycleId: toValue(cycleId) ?? undefined }) });
}

/** The shared detail of one goal, in the viewer's projection. */
export function useGoal(goalId: MaybeRefOrGetter<string>): HuvelaQuery<GoalDetail> {
  return useHuvelaQuery<GoalDetail>(() => `${BASE}/goals/${toValue(goalId)}`);
}

/** The Organization's and the units' goals of a cycle, one unit's when given. */
export function useCollectiveGoals(scope: MaybeRefOrGetter<{ cycleId: string; unitId?: string | null }>): HuvelaQuery<GoalCard[]> {
  return useHuvelaQuery<GoalCard[]>(`${BASE}/collective`, {
    query: () => {
      const value = toValue(scope);
      return { cycleId: value.cycleId, unitId: value.unitId ?? undefined };
    },
    isEmpty: cards => cards.length === 0,
  });
}

/** The goals of one Person's relationships the viewer sees (the Person Record tab). */
export function usePersonGoals(personId: MaybeRefOrGetter<string>): HuvelaQuery<GoalCard[]> {
  return useHuvelaQuery<GoalCard[]>(() => `${BASE}/people/${toValue(personId)}`, { isEmpty: cards => cards.length === 0 });
}

/** Drafts a goal (send an idempotency key). */
export function useDraftGoal(): HuvelaCommand<DraftGoalBody, GoalDetail> {
  return useHuvelaCommand<DraftGoalBody, GoalDetail>('POST', `${BASE}/goals`);
}

/** Changes a goal's definition (send the version read). */
export function useEditGoal(goalId: MaybeRefOrGetter<string>) {
  return useHuvelaCommand<{ definition: DefinitionBody; reason?: string; kind?: 'change' | 'correction' }, { outcome: 'edited' | 'revised' | 'revision_pending'; goal: GoalDetail }>('PUT', () => `${BASE}/goals/${toValue(goalId)}`);
}

export function usePlanActions(planId: MaybeRefOrGetter<string>) {
  const path = (action: string) => () => `${BASE}/plans/${toValue(planId)}/${action}`;
  return {
    submit: useHuvelaCommand<Record<string, never>, { version: number }>('POST', path('submit')),
    withdraw: useHuvelaCommand<Record<string, never>, { version: number }>('POST', path('withdraw')),
  };
}

/** The life-cycle actions of a goal (send the version read). */
export function useGoalActions(goalId: MaybeRefOrGetter<string>) {
  const path = (action: string) => () => `${BASE}/goals/${toValue(goalId)}/${action}`;
  return {
    activate: useHuvelaCommand<Record<string, never>, GoalDetail>('POST', path('activate')),
    acknowledge: useHuvelaCommand<{ disagreement?: string }, GoalDetail>('POST', path('acknowledge')),
    cancel: useHuvelaCommand<{ reason: string }, GoalDetail>('POST', path('cancel')),
    audience: useHuvelaCommand<{ visibility?: Visibility; contributors?: readonly ({ relationshipId: string } | { unitId: string })[]; namedViewers?: readonly string[] }, GoalDetail>('PUT', path('audience')),
  };
}

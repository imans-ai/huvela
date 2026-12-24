/**
 * The reads and writes of the Goal Update screens. Exported by the group's client entry
 * (`./index.ts`); the components of this folder import them from here.
 */
import { type MaybeRefOrGetter, toValue } from 'vue';
import { type HuvelaCommand, type HuvelaQuery, useHuvelaCommand, useHuvelaQuery } from '../../../kernel/screens';
import type { AttentionRow, GoalUpdatesView, TeamGoals, UpdateBody } from './model';

const BASE = '/api/huvela/ui/goals';

/** The Goal Updates of one goal as the viewer sees it. */
export function useGoalUpdates(goalId: MaybeRefOrGetter<string>): HuvelaQuery<GoalUpdatesView> {
  return useHuvelaQuery<GoalUpdatesView>(() => `${BASE}/goals/${toValue(goalId)}/updates`);
}

/** Posts a Goal Update (send an idempotency key). */
export function usePostUpdate(goalId: MaybeRefOrGetter<string>): HuvelaCommand<UpdateBody, GoalUpdatesView> {
  return useHuvelaCommand<UpdateBody, GoalUpdatesView>('POST', () => `${BASE}/goals/${toValue(goalId)}/updates`);
}

/** Corrects one's own Goal Update, with a reason. */
export function useCorrectUpdate(updateId: MaybeRefOrGetter<string>): HuvelaCommand<UpdateBody & { reason: string }, GoalUpdatesView> {
  return useHuvelaCommand<UpdateBody & { reason: string }, GoalUpdatesView>('POST', () => `${BASE}/updates/${toValue(updateId)}/correct`);
}

/** Leaves the previous manager's hand-over note on a goal. */
export function useHandoverNote(goalId: MaybeRefOrGetter<string>): HuvelaCommand<{ text: string }, { id: string; goalId: string }> {
  return useHuvelaCommand<{ text: string }, { id: string; goalId: string }>('POST', () => `${BASE}/goals/${toValue(goalId)}/handover-note`);
}

/** One row per current report, ordered by what needs action; one cycle when given. */
export function useTeamGoals(cycleId: MaybeRefOrGetter<string | null> = null): HuvelaQuery<TeamGoals> {
  return useHuvelaQuery<TeamGoals>(`${BASE}/team`, { query: () => ({ cycleId: toValue(cycleId) ?? undefined }) });
}

/** The viewer's goals worklist. */
export function useGoalsAttention(cycleId: MaybeRefOrGetter<string | null> = null): HuvelaQuery<AttentionRow[]> {
  return useHuvelaQuery<AttentionRow[]>(`${BASE}/attention`, { query: () => ({ cycleId: toValue(cycleId) ?? undefined }) });
}

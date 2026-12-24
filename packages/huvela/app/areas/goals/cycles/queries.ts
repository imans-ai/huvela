/**
 * The reads and writes of the Goal Cycle screens. Exported by the group's client entry
 * (`./index.ts`); the components of this folder import them from here.
 */
import { type MaybeRefOrGetter, toValue } from 'vue';
import { type HuvelaCommand, type HuvelaQuery, useHuvelaCommand, useHuvelaQuery } from '../../../kernel/screens';
import { type CycleView, type SaveCycleBody, sortCycles } from './model';

const BASE = '/api/huvela/ui/goals/cycles';

/** Every Goal Cycle with its phase today, the open ones first. */
export function useGoalCycles(): HuvelaQuery<CycleView[]> {
  return useHuvelaQuery<CycleView[], CycleView[]>(BASE, {
    select: rows => sortCycles(rows),
    isEmpty: rows => rows.length === 0,
  });
}

/** One Goal Cycle. */
export function useGoalCycle(id: MaybeRefOrGetter<string>): HuvelaQuery<CycleView> {
  return useHuvelaQuery<CycleView>(() => `${BASE}/${toValue(id)}`);
}

/** Creates a cycle (send an idempotency key). */
export function useCreateCycle(): HuvelaCommand<SaveCycleBody, CycleView> {
  return useHuvelaCommand<SaveCycleBody, CycleView>('POST', BASE);
}

/** Changes a cycle (send the version read). */
export function useChangeCycle(id: MaybeRefOrGetter<string>): HuvelaCommand<SaveCycleBody, CycleView> {
  return useHuvelaCommand<SaveCycleBody, CycleView>('PUT', () => `${BASE}/${toValue(id)}`);
}

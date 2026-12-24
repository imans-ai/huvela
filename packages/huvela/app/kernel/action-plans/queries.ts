/**
 * The action-plans module's reads and commands for the screens: one composable per route. Exported
 * by the module's client entry (`./index.ts`); the components of this folder import them from here.
 */
import { type MaybeRefOrGetter, toValue } from 'vue';
import { type HuvelaQuery, type ListPage, type ListReadState, useHuvelaCommand, useHuvelaList, useHuvelaQuery } from '../screens';
import type { ActionStatus, MyActionView, PersonMatch, PlanOutcome, PlanStatus, PlanView, SharedRow, UpdateStatus } from './types';

const BASE = '/api/huvela/ui/action-plans';

/** One plan as the viewer reaches it. */
export function usePlan(planId: MaybeRefOrGetter<string>): HuvelaQuery<PlanView> {
  return useHuvelaQuery<PlanView>(() => `${BASE}/${toValue(planId)}`);
}

/** The shared view: a page of plans and other areas' actions for the list's state, within `origins` when given. */
export function useSharedPlans(list: ListReadState, origins: MaybeRefOrGetter<readonly string[] | undefined>): HuvelaQuery<ListPage<SharedRow>> {
  return useHuvelaList<ListPage<SharedRow>>(BASE, list, () => {
    const fixed = toValue(origins);
    return fixed && fixed.length > 0 ? { origins: fixed.join(',') } : undefined;
  });
}

/** The viewer's own actions. */
export function useMyActions(): HuvelaQuery<readonly MyActionView[]> {
  return useHuvelaQuery<{ items: MyActionView[] }, readonly MyActionView[]>(`${BASE}/mine`, {
    select: response => response.items,
    isEmpty: rows => rows.length === 0,
  });
}

/** People matching a name (two letters at least), to own an action of the plan. */
export function useActionOwnerSearch(planId: MaybeRefOrGetter<string>, text: MaybeRefOrGetter<string>): HuvelaQuery<readonly PersonMatch[]> {
  return useHuvelaQuery<{ items: PersonMatch[] }, readonly PersonMatch[]>(() => `${BASE}/${toValue(planId)}/people`, {
    query: () => ({ text: toValue(text).trim() }),
    select: response => response.items,
    isEmpty: rows => rows.length === 0,
  });
}

/** The commands about one plan. */
export function usePlanCommands(planId: MaybeRefOrGetter<string>) {
  const at = (path: string) => () => `${BASE}/${toValue(planId)}/${path}`;
  return {
    activate: useHuvelaCommand<Record<string, never>, PlanStatus>('POST', at('activate')),
    addAction: useHuvelaCommand<{ title: string; ownerPersonId: string; dueOn: string }, ActionStatus>('POST', at('actions')),
    recordUpdate: useHuvelaCommand<{ status: UpdateStatus; note: string }, PlanStatus>('POST', at('updates')),
    close: useHuvelaCommand<{ outcome: PlanOutcome; reason: string | null }, PlanStatus>('POST', at('close')),
  };
}

/** The commands about one action. */
export function useActionCommands(actionId: MaybeRefOrGetter<string>) {
  const at = (path: string) => () => `${BASE}/actions/${toValue(actionId)}/${path}`;
  return {
    complete: useHuvelaCommand<Record<string, never>, ActionStatus>('POST', at('complete')),
    reschedule: useHuvelaCommand<{ dueOn: string; reason: string | null }, ActionStatus>('POST', at('reschedule')),
    drop: useHuvelaCommand<{ reason: string }, ActionStatus>('POST', at('drop')),
  };
}

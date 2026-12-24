/**
 * The composables of the `movements/engine` client group: one per read and one per command of its
 * routes, so the form, the lists and the Movement page never write a path.
 */
import { type MaybeRefOrGetter, toValue } from 'vue';
import { type HuvelaCommand, type HuvelaQuery, useHuvelaCommand, useHuvelaQuery } from '../../../../kernel/screens';
import type { MovementConsequence, MovementDetail, MovementList, MovementPage, MovementState, MovementType } from './types';

const BASE = '/api/huvela/ui/people/movements';

export interface MovementFilters {
  readonly state: MovementState | null;
  readonly type: MovementType | null;
}

/** The specialist list of Movements. */
export function useMovements(filters: MaybeRefOrGetter<MovementFilters>): HuvelaQuery<MovementList> {
  return useHuvelaQuery<MovementList>(BASE, {
    query: () => {
      const value = toValue(filters);
      return { ...(value.state ? { state: value.state } : {}), ...(value.type ? { type: value.type } : {}) };
    },
    isEmpty: data => data.items.length === 0,
  });
}

/** The Movements the viewer started ("My requests"). */
export function useMyMovementRequests(): HuvelaQuery<MovementList> {
  return useHuvelaQuery<MovementList>(`${BASE}/mine`, { isEmpty: data => data.items.length === 0 });
}

/** One Movement for its page. */
export function useMovement(id: MaybeRefOrGetter<string>): HuvelaQuery<MovementPage> {
  return useHuvelaQuery<MovementPage>(() => `${BASE}/${toValue(id)}`);
}

export interface ProposePayload {
  readonly id: string | null;
  readonly relationshipId: string;
  readonly type: MovementType;
  readonly effectiveDate: string;
  readonly reasonCode: string | null;
  readonly changes: Readonly<Record<string, unknown>>;
}

export function useProposeMovement(): HuvelaCommand<ProposePayload, MovementDetail> {
  return useHuvelaCommand<ProposePayload, MovementDetail>('POST', BASE);
}

/** What the Movement as the form holds it would do, saving nothing: the consequence panel's read (a POST, for its body). */
export function useMovementConsequence(): HuvelaCommand<ProposePayload, MovementConsequence> {
  return useHuvelaCommand<ProposePayload, MovementConsequence>('POST', `${BASE}/consequence`);
}

export function useSubmitMovement(id: MaybeRefOrGetter<string>): HuvelaCommand<Record<string, never>, MovementDetail> {
  return useHuvelaCommand<Record<string, never>, MovementDetail>('POST', () => `${BASE}/${toValue(id)}/submit`);
}

export function useWithdrawMovement(id: MaybeRefOrGetter<string>): HuvelaCommand<{ reason: string | null }, MovementDetail> {
  return useHuvelaCommand<{ reason: string | null }, MovementDetail>('POST', () => `${BASE}/${toValue(id)}/withdraw`);
}

export function useCancelMovement(id: MaybeRefOrGetter<string>): HuvelaCommand<{ reason: string }, MovementDetail> {
  return useHuvelaCommand<{ reason: string }, MovementDetail>('POST', () => `${BASE}/${toValue(id)}/cancel`);
}

export interface CorrectPayload {
  readonly changes: Readonly<Record<string, unknown>>;
  readonly reasonCode: string | null;
  readonly reason: string;
}

export function useCorrectMovement(id: MaybeRefOrGetter<string>): HuvelaCommand<CorrectPayload, MovementDetail> {
  return useHuvelaCommand<CorrectPayload, MovementDetail>('POST', () => `${BASE}/${toValue(id)}/correct`);
}

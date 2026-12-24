/**
 * The composables of the balance adjustments: the list, a relationship's balance to pick a lot
 * from, asking for an adjustment, restoring an expired lot's returned days and withdrawing a
 * pending adjustment.
 */
import { type MaybeRefOrGetter, toValue } from 'vue';
import { type HuvelaCommand, type HuvelaQuery, type QueryParams, useHuvelaCommand, useHuvelaQuery } from '../../../../kernel/screens';
import type { TypeBalanceView } from '../types';
import type { AdjustmentList, AdjustmentResult, AdjustmentState } from './types';

const BASE = '/api/huvela/ui/time-off';

export function useAdjustments(state: MaybeRefOrGetter<AdjustmentState | null>): HuvelaQuery<AdjustmentList> {
  return useHuvelaQuery<AdjustmentList>(`${BASE}/adjustments`, {
    query: () => {
      const value = toValue(state);
      const query: QueryParams = value ? { state: value } : {};
      return query;
    },
    isEmpty: data => data.items.length === 0,
  });
}

export interface RelationshipBalance {
  readonly relationshipId: string;
  readonly asOf: string;
  readonly types: readonly TypeBalanceView[];
}

/** One relationship's balance per type and lot, as HR reads it through a Grant. */
export function useRelationshipBalance(relationshipId: MaybeRefOrGetter<string>): HuvelaQuery<RelationshipBalance> {
  return useHuvelaQuery<RelationshipBalance>(`${BASE}/balances`, {
    query: () => ({ relationshipId: toValue(relationshipId) }),
    isEmpty: data => data.types.every(type => type.lots.length === 0),
  });
}

export interface AdjustmentBody {
  readonly relationshipId: string;
  readonly lotId: string;
  readonly quantity: string;
  readonly effectiveOn: string | null;
  readonly reason: string;
}

export interface RestoreBody {
  readonly relationshipId: string;
  readonly lotId: string;
  readonly quantity: string;
  readonly useBy: string;
  readonly reason: string;
}

export function useRequestAdjustment(): HuvelaCommand<AdjustmentBody, AdjustmentResult> {
  return useHuvelaCommand('POST', `${BASE}/adjustments`);
}

export function useRestoreExpired(): HuvelaCommand<RestoreBody, AdjustmentResult> {
  return useHuvelaCommand('POST', `${BASE}/adjustments/restore`);
}

export function useWithdrawAdjustment(adjustmentId: MaybeRefOrGetter<string>): HuvelaCommand<Record<string, never>, AdjustmentResult> {
  return useHuvelaCommand('POST', () => `${BASE}/adjustments/${toValue(adjustmentId)}/withdraw`);
}

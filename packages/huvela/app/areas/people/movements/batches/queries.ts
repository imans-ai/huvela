/**
 * The composables of the `movements/batches` client group: one per read and one per command of its
 * routes, so the screens never write a path.
 */
import { type MaybeRefOrGetter, toValue } from 'vue';
import { type HuvelaCommand, type HuvelaQuery, useHuvelaCommand, useHuvelaQuery } from '../../../../kernel/screens';
import type { BatchState, BatchSummary, BatchView, ProposePayload, ProposeResult, SubmitResult } from './types';

const BASE = '/api/huvela/ui/people/batches';

/** The batches, newest first, optionally in one state. */
export function useBatches(state: MaybeRefOrGetter<BatchState | null>): HuvelaQuery<readonly BatchSummary[]> {
  return useHuvelaQuery<readonly BatchSummary[]>(BASE, {
    query: () => (toValue(state) ? { state: toValue(state)! } : {}),
    isEmpty: items => items.length === 0 && !toValue(state),
  });
}

/** One batch with its preview. */
export function useBatch(id: MaybeRefOrGetter<string>): HuvelaQuery<BatchView> {
  return useHuvelaQuery<BatchView>(() => `${BASE}/${toValue(id)}`);
}

export function useProposeBatch(): HuvelaCommand<ProposePayload, ProposeResult> {
  return useHuvelaCommand<ProposePayload, ProposeResult>('POST', BASE);
}

export function useSubmitBatch(id: MaybeRefOrGetter<string>): HuvelaCommand<Record<string, never>, SubmitResult> {
  return useHuvelaCommand<Record<string, never>, SubmitResult>('POST', () => `${BASE}/${toValue(id)}/submit`);
}

export function useWithdrawBatch(id: MaybeRefOrGetter<string>): HuvelaCommand<{ reason: string }, BatchSummary> {
  return useHuvelaCommand<{ reason: string }, BatchSummary>('POST', () => `${BASE}/${toValue(id)}/withdraw`);
}

export function useRemoveBatchRows(id: MaybeRefOrGetter<string>): HuvelaCommand<{ relationshipIds: string[]; reason: string | null }, BatchView> {
  return useHuvelaCommand<{ relationshipIds: string[]; reason: string | null }, BatchView>('POST', () => `${BASE}/${toValue(id)}/rows/remove`);
}

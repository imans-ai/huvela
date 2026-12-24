/**
 * The Collective Absence routes as screen queries and commands (`app/kernel/screens/README.md`),
 * one per route.
 */
import { type MaybeRefOrGetter, toValue } from 'vue';
import { type HuvelaCommand, type HuvelaQuery, type QueryParams, useHuvelaCommand, useHuvelaQuery } from '../../../../kernel/screens';
import type { ApplyResult, CollectiveBody, CollectiveDetail, CollectiveResult, CollectiveState, CollectiveSummary } from './types';

const BASE = '/api/huvela/ui/time-off/collective';

export function useCollectiveAbsences(filters: MaybeRefOrGetter<{ legalEntityId?: string | null; state?: CollectiveState | null }> = {}): HuvelaQuery<{ readonly items: readonly CollectiveSummary[] }> {
  return useHuvelaQuery<{ readonly items: readonly CollectiveSummary[] }>(BASE, {
    query: () => {
      const value = toValue(filters);
      const query: QueryParams = { legalEntityId: value.legalEntityId ?? undefined, state: value.state ?? undefined };
      return query;
    },
    isEmpty: data => data.items.length === 0,
  });
}

export function useCollectiveAbsence(id: MaybeRefOrGetter<string>): HuvelaQuery<CollectiveDetail> {
  return useHuvelaQuery<CollectiveDetail>(() => `${BASE}/${toValue(id)}`);
}

export function useSaveCollective(): HuvelaCommand<CollectiveBody, CollectiveResult> {
  return useHuvelaCommand('POST', BASE);
}

export function useSubmitCollective(id: MaybeRefOrGetter<string>): HuvelaCommand<Record<string, never>, CollectiveResult> {
  return useHuvelaCommand('POST', () => `${BASE}/${toValue(id)}/submit`);
}

export function useApplyCollective(id: MaybeRefOrGetter<string>): HuvelaCommand<Record<string, never>, ApplyResult> {
  return useHuvelaCommand('POST', () => `${BASE}/${toValue(id)}/apply`);
}

export function useCancelCollective(id: MaybeRefOrGetter<string>): HuvelaCommand<{ readonly reason: string }, CollectiveResult> {
  return useHuvelaCommand('POST', () => `${BASE}/${toValue(id)}/cancel`);
}

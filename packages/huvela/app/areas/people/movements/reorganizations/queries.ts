/**
 * The composables of the `movements/reorganizations` client group: one per read and one per command
 * of its routes, so the screens never write a path.
 */
import { type MaybeRefOrGetter, toValue } from 'vue';
import { type HuvelaCommand, type HuvelaQuery, useHuvelaCommand, useHuvelaQuery } from '../../../../kernel/screens';
import type { PlanPayload, ReorganizationState, ReorganizationSummary, ReorganizationView } from './types';

const BASE = '/api/huvela/ui/people/reorganizations';

export function useReorganizations(state: MaybeRefOrGetter<ReorganizationState | null>): HuvelaQuery<readonly ReorganizationSummary[]> {
  return useHuvelaQuery<readonly ReorganizationSummary[]>(BASE, {
    query: () => (toValue(state) ? { state: toValue(state)! } : {}),
    isEmpty: items => items.length === 0 && !toValue(state),
  });
}

export function useReorganization(id: MaybeRefOrGetter<string>): HuvelaQuery<ReorganizationView> {
  return useHuvelaQuery<ReorganizationView>(() => `${BASE}/${toValue(id)}`);
}

export function usePlanReorganization(): HuvelaCommand<PlanPayload, ReorganizationView> {
  return useHuvelaCommand<PlanPayload, ReorganizationView>('POST', BASE);
}

export function useChangeReorganization(id: MaybeRefOrGetter<string>): HuvelaCommand<PlanPayload, ReorganizationView> {
  return useHuvelaCommand<PlanPayload, ReorganizationView>('PUT', () => `${BASE}/${toValue(id)}`);
}

export function useSubmitReorganization(id: MaybeRefOrGetter<string>): HuvelaCommand<Record<string, never>, ReorganizationSummary> {
  return useHuvelaCommand<Record<string, never>, ReorganizationSummary>('POST', () => `${BASE}/${toValue(id)}/submit`);
}

export function useWithdrawReorganization(id: MaybeRefOrGetter<string>): HuvelaCommand<{ reason: string }, ReorganizationSummary> {
  return useHuvelaCommand<{ reason: string }, ReorganizationSummary>('POST', () => `${BASE}/${toValue(id)}/withdraw`);
}

export function useCancelReorganization(id: MaybeRefOrGetter<string>): HuvelaCommand<{ reason: string }, ReorganizationSummary> {
  return useHuvelaCommand<{ reason: string }, ReorganizationSummary>('POST', () => `${BASE}/${toValue(id)}/cancel`);
}

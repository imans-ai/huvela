/**
 * The Blackout Period routes as screen queries and commands (`app/kernel/screens/README.md`), one
 * per route.
 */
import { type MaybeRefOrGetter, toValue } from 'vue';
import { type HuvelaCommand, type HuvelaQuery, type QueryParams, useHuvelaCommand, useHuvelaQuery } from '../../../../kernel/screens';
import type { BlackoutBody, BlackoutView } from './types';

const BASE = '/api/huvela/ui/time-off/blackouts';

export function useBlackoutPeriods(filters: MaybeRefOrGetter<{ legalEntityId?: string | null; includeEnded?: boolean }> = {}): HuvelaQuery<{ readonly items: readonly BlackoutView[] }> {
  return useHuvelaQuery<{ readonly items: readonly BlackoutView[] }>(BASE, {
    query: () => {
      const value = toValue(filters);
      const query: QueryParams = { legalEntityId: value.legalEntityId ?? undefined, includeEnded: value.includeEnded ? 'true' : undefined };
      return query;
    },
    isEmpty: data => data.items.length === 0,
  });
}

export function useSaveBlackout(): HuvelaCommand<BlackoutBody, BlackoutView> {
  return useHuvelaCommand('POST', BASE);
}

export function useEndBlackout(id: MaybeRefOrGetter<string>): HuvelaCommand<Record<string, never>, BlackoutView> {
  return useHuvelaCommand('POST', () => `${BASE}/${toValue(id)}/end`);
}

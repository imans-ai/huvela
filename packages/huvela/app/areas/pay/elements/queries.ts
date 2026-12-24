/** The composables of the Pay Element screens. */
import { type MaybeRefOrGetter, toValue } from 'vue';
import { type HuvelaQuery, useHuvelaQuery } from '../../../kernel/screens';
import type { PayElementRow } from './types';

/** The Organization's Pay Elements; with a Legal Entity, each with its classification today. */
export function usePayElements(legalEntityId: MaybeRefOrGetter<string | null>): HuvelaQuery<readonly PayElementRow[]> {
  return useHuvelaQuery<readonly PayElementRow[]>('/api/huvela/ui/pay/elements', {
    query: () => (toValue(legalEntityId) ? { legalEntityId: toValue(legalEntityId)! } : {}),
    isEmpty: rows => rows.length === 0,
  });
}

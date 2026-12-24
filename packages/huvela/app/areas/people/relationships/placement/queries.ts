/**
 * The composables of the `relationships/placement` client group, so the section, the steps and the
 * cells never write a path.
 */
import { type MaybeRefOrGetter, toValue } from 'vue';
import { type HuvelaQuery, useHuvelaQuery } from '../../../../kernel/screens';
import type { ManagerCandidate, Placement } from './types';

const BASE = '/api/huvela/ui/people';

/** Where a Person's relationships the viewer may see sit: the four groups with their history. */
export function usePlacement(personId: MaybeRefOrGetter<string>, on: MaybeRefOrGetter<string | null> = null): HuvelaQuery<Placement> {
  return useHuvelaQuery<Placement>(() => `${BASE}/persons/${toValue(personId)}/placement`, {
    query: () => (toValue(on) ? { on: toValue(on)! } : {}),
    isEmpty: data => data.relationships.length === 0,
  });
}

/** Relationships that may be named as a manager on a date, matching the typed words. */
export function useManagerCandidates(text: MaybeRefOrGetter<string>, on: MaybeRefOrGetter<string>): HuvelaQuery<readonly ManagerCandidate[]> {
  return useHuvelaQuery<{ items: readonly ManagerCandidate[] }, readonly ManagerCandidate[]>(`${BASE}/relationships/managers`, {
    query: () => ({ text: toValue(text).trim(), ...(toValue(on) ? { on: toValue(on) } : {}) }),
    select: response => response.items,
    isEmpty: rows => rows.length === 0,
  });
}

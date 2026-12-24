/**
 * The composables of the `identity/lifecycle` client group: one per route, so pages and tabs never
 * write a path.
 */
import { type MaybeRefOrGetter, toValue } from 'vue';
import { type HuvelaCommand, type HuvelaQuery, useHuvelaCommand, useHuvelaQuery } from '../../../../kernel/screens';
import type { MergePreview, MergeResult, PersonAccess, RetainedRecord } from './types';

const BASE = '/api/huvela/ui/people';

/** The Access tab: who reaches the Person today, and where the record stands. */
export function usePersonAccess(personId: MaybeRefOrGetter<string>): HuvelaQuery<PersonAccess> {
  return useHuvelaQuery<PersonAccess>(() => `${BASE}/persons/${toValue(personId)}/access`);
}

/** What merging `absorbed` into `survivor` would compare and move, and why it would be refused. */
export function useMergePreview(pair: MaybeRefOrGetter<{ survivor: string; absorbed: string }>): HuvelaQuery<MergePreview> {
  return useHuvelaQuery<MergePreview>(`${BASE}/merge-preview`, {
    query: () => ({ survivorId: toValue(pair).survivor, absorbedId: toValue(pair).absorbed }),
  });
}

/** Merges the absorbed Person into the survivor; send the absorbed Person's version. */
export function useMergePersons(): HuvelaCommand<{ survivorId: string; absorbedId: string; reason: string }, MergeResult> {
  return useHuvelaCommand<{ survivorId: string; absorbedId: string; reason: string }, MergeResult>('POST', `${BASE}/merges`);
}

/** Reads a restricted record with a reason (a read, sent as POST so the reason stays out of the address). */
export function useRetainedRecord(personId: MaybeRefOrGetter<string>): HuvelaCommand<{ reason: string }, RetainedRecord> {
  return useHuvelaCommand<{ reason: string }, RetainedRecord>('POST', () => `${BASE}/persons/${toValue(personId)}/retained`);
}

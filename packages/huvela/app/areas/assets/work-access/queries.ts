/**
 * The work-access group's reads and commands for the screens: one composable per route.
 */
import type { MaybeRefOrGetter } from 'vue';
import { toValue } from 'vue';
import { useHuvelaCommand, useHuvelaQuery } from '../../../kernel/screens';
import type { AccessQueue, ReviewRow, WorkAccessRow, WorkResourceRow } from './types';

const BASE = '/api/huvela/ui/assets';

export function useAccessQueue() {
  return useHuvelaQuery<AccessQueue>(`${BASE}/work-access/queue`, {
    isEmpty: queue => Object.values(queue).every(section => section.length === 0),
  });
}

export function useWorkResources(options: { includeInactive?: boolean } = {}) {
  return useHuvelaQuery<WorkResourceRow[]>(`${BASE}/work-resources`, { query: { includeInactive: options.includeInactive ? 'true' : undefined }, isEmpty: rows => rows.length === 0 });
}

export function useMyWorkAccess() {
  return useHuvelaQuery<WorkAccessRow[]>(`${BASE}/work-access/mine`, { isEmpty: rows => rows.length === 0 });
}

export function useReviewsDue() {
  return useHuvelaQuery<ReviewRow[]>(`${BASE}/work-access/reviews`, { isEmpty: rows => rows.length === 0 });
}

export function useOwnerApprovalsDue() {
  return useHuvelaQuery<WorkAccessRow[]>(`${BASE}/work-access/owner-approvals`, { isEmpty: rows => rows.length === 0 });
}

/** The Work Access of a Person under every relationship (the Person Record tab). */
export function useWorkAccessOf(personId: MaybeRefOrGetter<string>) {
  return useHuvelaQuery<WorkAccessRow[]>(`${BASE}/work-access/of`, { query: () => ({ personId: toValue(personId), includeClosed: 'true' }), isEmpty: rows => rows.length === 0 });
}

/** Every work-access command the screens send, by route. */
export function useWorkAccessCommands() {
  return {
    saveResource: useHuvelaCommand<Record<string, unknown>, WorkResourceRow>('POST', `${BASE}/work-resources`),
    requestAccess: useHuvelaCommand<Record<string, unknown>, { id: string; state: string }>('POST', `${BASE}/work-access`),
    decideAsOwner: useHuvelaCommand<{ accessId: string; approve: boolean; reason?: string | null }, { id: string; state: string }>('POST', `${BASE}/work-access/owner-decision`),
    activate: useHuvelaCommand<{ accessId: string; accountIdentifier: string | null }, { id: string; version: number }>('POST', `${BASE}/work-access/activate`),
    requestRemoval: useHuvelaCommand<{ accessId: string; reason: string; at?: string | null }, { id: string; version: number }>('POST', `${BASE}/work-access/removal`),
    confirmRemoval: useHuvelaCommand<{ accessId: string }, { id: string; version: number }>('POST', `${BASE}/work-access/removal-confirm`),
    reportFailed: useHuvelaCommand<{ accessId: string; note: string }, { id: string; version: number }>('POST', `${BASE}/work-access/removal-failed`),
    claim: useHuvelaCommand<{ accessId: string }, { id: string; version: number }>('POST', `${BASE}/work-access/claim`),
    answerReview: useHuvelaCommand<{ reviewId: string; answer: 'keep' | 'remove'; note?: string | null }, { id: string; version: number }>('POST', `${BASE}/work-access/reviews-answer`),
  };
}

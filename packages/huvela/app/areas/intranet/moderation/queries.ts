/**
 * The moderation reads and commands for the screens: one composable per route.
 */
import { type MaybeRefOrGetter, toValue } from 'vue';
import { useHuvelaCommand, useHuvelaQuery } from '../../../kernel/screens';
import type { ReportTarget, AuthorCaseView, CaseView, Outcome, QueueFilter, QueueView, ReportReason, ReportResult, RestrictionReason, RestrictionView } from './types';

const BASE = '/api/huvela/ui/intranet';

export function useModerationQueue(view: MaybeRefOrGetter<QueueFilter>) {
  return useHuvelaQuery<QueueView>(`${BASE}/moderation`, {
    query: () => ({ view: toValue(view) }),
    isEmpty: queue => queue.items.length === 0 && queue.restrictions.length === 0,
  });
}

export function useModerationCase(id: MaybeRefOrGetter<string>) {
  return useHuvelaQuery<CaseView>(() => `${BASE}/moderation/${toValue(id)}`);
}

export interface ReportInput {
  readonly target: ReportTarget;
  readonly reason: ReportReason;
  readonly note?: string | null;
  readonly shareWithEthics?: boolean;
}

export interface RestrictInput {
  readonly personId: string;
  readonly spaceId?: string | null;
  readonly days: number;
  readonly reason: RestrictionReason;
  readonly note?: string | null;
  readonly caseId?: string | null;
}

export function useReport() {
  return useHuvelaCommand<ReportInput, ReportResult>('POST', `${BASE}/reports`);
}

export function useAppeal(caseId: MaybeRefOrGetter<string>) {
  return useHuvelaCommand<{ text: string }, AuthorCaseView>('POST', () => `${BASE}/moderation/${toValue(caseId)}/appeal`);
}

/** The moderators' commands on one case. */
export function useCaseCommands(caseId: MaybeRefOrGetter<string>) {
  return {
    decide: useHuvelaCommand<{ outcome: Outcome; reason?: string | null }, CaseView>('POST', () => `${BASE}/moderation/${toValue(caseId)}/decide`),
    handOver: useHuvelaCommand<Record<string, never>, CaseView>('POST', () => `${BASE}/moderation/${toValue(caseId)}/ethics`),
  };
}

export function useRestrictionCommands() {
  return {
    restrict: useHuvelaCommand<RestrictInput | { confirm: string }, RestrictionView>('POST', `${BASE}/restrictions`),
  };
}

export function useEndRestriction(id: MaybeRefOrGetter<string>) {
  return useHuvelaCommand<{ reason?: string | null }, RestrictionView>('POST', () => `${BASE}/restrictions/${toValue(id)}/end`);
}

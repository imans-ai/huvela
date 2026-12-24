/** The `treatment` group's reads and commands, as screens use them (`app/kernel/screens/README.md`). */
import type { MaybeRefOrGetter } from 'vue';
import { toValue } from 'vue';
import { useHuvelaCommand, useHuvelaQuery } from '../../../kernel/screens';
import type {
  AdjustmentContext, ContestState, ContestView, DeclareTimeInput, DeclaredTimeView, RequestTreatmentInput, TreatmentLists, TreatmentRequestView,
} from './types';

const BASE = '/api/huvela/ui/worktime';

const isEmptyLists = (data: TreatmentLists) => data.requests.length + data.declared.length + data.contests.length + data.hidden === 0;

/** My requests, Declared Time and Contests. */
export function useMyTreatments() {
  return useHuvelaQuery<TreatmentLists & { linked: boolean }>(`${BASE}/me/treatments`, {
    isEmpty: data => data.linked && isEmptyLists(data),
  });
}

/** What the form needs to fix one of my days; nothing is read until a day is chosen. */
export function useAdjustmentContext(day: MaybeRefOrGetter<string>) {
  return useHuvelaQuery<AdjustmentContext>(`${BASE}/me/adjustment`, { query: () => ({ day: toValue(day) }) });
}

/** The manager's queue. */
export function useTeamTreatmentQueue() {
  return useHuvelaQuery<TreatmentLists>(`${BASE}/team/treatments`, { isEmpty: isEmptyLists });
}

/** Every request, Declared Time and Contest in the specialist's population. */
export function useTreatmentRequests(state: MaybeRefOrGetter<'open' | 'closed' | 'all'>) {
  return useHuvelaQuery<TreatmentLists>(`${BASE}/treatments`, {
    query: () => ({ state: toValue(state) }),
    isEmpty: isEmptyLists,
  });
}

export interface ContestInput {
  readonly relationshipId: string;
  readonly target: 'day' | 'treatment';
  readonly targetId?: string | null;
  readonly day?: string | null;
  readonly text: string;
}

export type Decision = 'approve' | 'reject' | 'return';
export type ContestOutcome = Extract<ContestState, 'upheld' | 'partly_upheld' | 'dismissed'>;

export const useRequestTreatment = () => useHuvelaCommand<RequestTreatmentInput, TreatmentRequestView>('POST', `${BASE}/me/treatments`);
export const useDeclareTime = () => useHuvelaCommand<DeclareTimeInput, DeclaredTimeView>('POST', `${BASE}/me/declared-time`);
export const useContest = () => useHuvelaCommand<ContestInput, ContestView>('POST', `${BASE}/me/contests`);
export const useWithdrawTreatment = (id: MaybeRefOrGetter<string>) =>
  useHuvelaCommand<{ reason?: string | null }, TreatmentRequestView>('POST', () => `${BASE}/treatments/${toValue(id)}/withdraw`);
export const useWithdrawDeclaredTime = (id: MaybeRefOrGetter<string>) =>
  useHuvelaCommand<Record<string, never>, DeclaredTimeView>('POST', () => `${BASE}/declared-time/${toValue(id)}/withdraw`);
export const useWithdrawContest = (id: MaybeRefOrGetter<string>) =>
  useHuvelaCommand<Record<string, never>, ContestView>('POST', () => `${BASE}/contests/${toValue(id)}/withdraw`);
export const useDecideTreatment = (id: MaybeRefOrGetter<string>) =>
  useHuvelaCommand<{ outcome: Decision; comment?: string | null }, TreatmentRequestView>('POST', () => `${BASE}/treatments/${toValue(id)}/decide`);
export const useAnswerContest = (id: MaybeRefOrGetter<string>) =>
  useHuvelaCommand<{ outcome: ContestOutcome; answer: string }, ContestView>('POST', () => `${BASE}/contests/${toValue(id)}/answer`);

/**
 * The requests group's composables: its reads and commands. Exported by the group's client entry;
 * the components of this folder import them from here.
 */
import { type MaybeRefOrGetter, toValue } from 'vue';
import { type HuvelaCommand, type HuvelaQuery, useHuvelaCommand, useHuvelaQuery } from '../../../kernel/screens';
import type { MyTimeOffView, RequestBody, RequestDetailView, RequestPreview, RequestResult, TeamTimeOffView } from './types';

const BASE = '/api/huvela/ui/time-off';

/** The viewer's own time off: balances, types they may ask for, absences and requests. */
export function useMyTimeOff(): HuvelaQuery<MyTimeOffView> {
  return useHuvelaQuery<MyTimeOffView>(`${BASE}/me`);
}

/** A manager's view of their reports in a range. */
export function useTeamTimeOff(range: MaybeRefOrGetter<{ from?: string; to?: string }>): HuvelaQuery<TeamTimeOffView> {
  return useHuvelaQuery<TeamTimeOffView>(`${BASE}/team`, { query: () => ({ ...toValue(range) }) });
}

/** One request with its periods, trail and actions. */
export function useTimeOffRequest(requestId: MaybeRefOrGetter<string>): HuvelaQuery<RequestDetailView> {
  return useHuvelaQuery<RequestDetailView>(() => `${BASE}/requests/${toValue(requestId)}`);
}

/** The request form's live check (a read sent as POST, since it carries the periods). */
export function usePreviewRequest(): HuvelaCommand<RequestBody & { requestId?: string | null }, RequestPreview> {
  return useHuvelaCommand('POST', `${BASE}/requests/preview`);
}

export function useDraftRequest(): HuvelaCommand<RequestBody & { submit?: boolean }, RequestResult> {
  return useHuvelaCommand('POST', `${BASE}/requests`);
}

export function useGiveNotice(): HuvelaCommand<RequestBody, RequestResult> {
  return useHuvelaCommand('POST', `${BASE}/requests/notice`);
}

export function useUpdateRequest(requestId: MaybeRefOrGetter<string>): HuvelaCommand<RequestBody, RequestResult> {
  return useHuvelaCommand('PATCH', () => `${BASE}/requests/${toValue(requestId)}`);
}

export function useSubmitRequest(requestId: MaybeRefOrGetter<string>): HuvelaCommand<Record<string, never>, RequestResult> {
  return useHuvelaCommand('POST', () => `${BASE}/requests/${toValue(requestId)}/submit`);
}

export function useWithdrawRequest(requestId: MaybeRefOrGetter<string>): HuvelaCommand<{ reason?: string | null }, RequestResult> {
  return useHuvelaCommand('POST', () => `${BASE}/requests/${toValue(requestId)}/withdraw`);
}

export function useCancelRequest(requestId: MaybeRefOrGetter<string>): HuvelaCommand<{ reason: string }, RequestResult> {
  return useHuvelaCommand('POST', () => `${BASE}/requests/${toValue(requestId)}/cancel`);
}

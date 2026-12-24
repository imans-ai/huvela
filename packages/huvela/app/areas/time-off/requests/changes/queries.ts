/**
 * The composables of the changes to an approved request: the read of a request's changes, amending
 * and cancelling. A waiting change is withdrawn with the requests group's `useWithdrawRequest`.
 */
import { type MaybeRefOrGetter, toValue } from 'vue';
import { type HuvelaCommand, type HuvelaQuery, useHuvelaCommand, useHuvelaQuery } from '../../../../kernel/screens';
import type { ChangeLens, ChangeResult, RequestChangesView } from './types';

const BASE = '/api/huvela/ui/time-off/requests';

export function useRequestChanges(requestId: MaybeRefOrGetter<string>, lens: MaybeRefOrGetter<ChangeLens> = 'self'): HuvelaQuery<RequestChangesView> {
  return useHuvelaQuery<RequestChangesView>(() => `${BASE}/${toValue(requestId)}/changes`, { query: () => ({ lens: toValue(lens) }) });
}

export interface AmendBody {
  readonly periods: readonly { readonly startsOn: string; readonly endsOn: string; readonly dayPart: 'full' }[];
  readonly note: string | null;
}

export function useAmendRequest(requestId: MaybeRefOrGetter<string>): HuvelaCommand<AmendBody, ChangeResult> {
  return useHuvelaCommand('POST', () => `${BASE}/${toValue(requestId)}/amend`);
}

export function useRequestCancellation(requestId: MaybeRefOrGetter<string>): HuvelaCommand<{ reason: string }, ChangeResult> {
  return useHuvelaCommand('POST', () => `${BASE}/${toValue(requestId)}/request-cancellation`);
}

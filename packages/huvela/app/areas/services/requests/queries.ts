/**
 * The Service Request reads and commands for the screens: one composable per route.
 */
import { type MaybeRefOrGetter, toValue } from 'vue';
import { useHuvelaCommand, useHuvelaQuery } from '../../../kernel/screens';
import type {
  DeskListView, DeskRequestDetail, DeskRequestList, DraftView, IntakeServiceView, MyRequestDetail, RequestResult, ServiceFormView, SubmitInput, SubmitResult,
} from './types';

const BASE = '/api/huvela/ui/services';

/** A Desk Service's form as the viewer opens it, with their draft. */
export function useServiceForm(key: MaybeRefOrGetter<string>) {
  return useHuvelaQuery<ServiceFormView>(() => `${BASE}/forms/${encodeURIComponent(toValue(key))}`);
}

/** One of the viewer's Service Requests, through the requester lens. */
export function useMyServiceRequest(id: MaybeRefOrGetter<string>) {
  return useHuvelaQuery<MyRequestDetail>(() => `${BASE}/my-requests/${encodeURIComponent(toValue(id))}`);
}

/** One Service Request, through the Desk lens. */
export function useDeskRequest(id: MaybeRefOrGetter<string>) {
  return useHuvelaQuery<DeskRequestDetail>(() => `${BASE}/desk/requests/${encodeURIComponent(toValue(id))}`);
}

/** The requests the viewer reads as a Desk Agent: open, or with Replies to tell. */
export function useDeskRequests(view: MaybeRefOrGetter<DeskListView>) {
  return useHuvelaQuery<DeskRequestList>(`${BASE}/desk/requests`, {
    query: () => ({ view: toValue(view) }),
    isEmpty: list => list.items.length === 0,
  });
}

/** The Desk Services an agent may take a request for. */
export function useIntakeServices() {
  return useHuvelaQuery<{ items: readonly IntakeServiceView[] }>(`${BASE}/desk/services`, { isEmpty: list => list.items.length === 0 });
}

/** Sends a request: the viewer's own (`mine`) or one taken at the Desk (`desk`). */
export function useSubmitRequest(from: 'mine' | 'desk') {
  return useHuvelaCommand<SubmitInput, SubmitResult>('POST', from === 'desk' ? `${BASE}/desk/requests` : `${BASE}/requests`);
}

/** Keeps the viewer's unsent form for seven days. */
export function useSaveDraft(key: MaybeRefOrGetter<string>) {
  return useHuvelaCommand<Omit<SubmitInput, 'serviceKey'>, DraftView>('PUT', () => `${BASE}/drafts/${encodeURIComponent(toValue(key))}`);
}

/** The requester's own actions on their request. */
export function useMyRequestActions(id: MaybeRefOrGetter<string>) {
  const path = () => `${BASE}/my-requests/${encodeURIComponent(toValue(id))}`;
  return {
    reply: useHuvelaCommand<{ body: string }, RequestResult>('POST', () => `${path()}/replies`),
    cancel: useHuvelaCommand<{ reason?: string | null }, RequestResult>('POST', () => `${path()}/cancel`),
    reopen: useHuvelaCommand<{ reason: string }, RequestResult>('POST', () => `${path()}/reopen`),
    rate: useHuvelaCommand<{ value: 'satisfied' | 'not_satisfied'; comment?: string }, RequestResult>('POST', () => `${path()}/rating`),
  };
}

export function useFollowUp(id: MaybeRefOrGetter<string>) {
  return useHuvelaCommand<Pick<SubmitInput, 'answers' | 'relationshipId'>, SubmitResult>('POST', () => `${BASE}/my-requests/${encodeURIComponent(toValue(id))}/follow-up`);
}

/** A Desk Agent's actions on a request. */
export function useDeskActions(id: MaybeRefOrGetter<string>) {
  const path = (action: string) => () => `${BASE}/desk/requests/${encodeURIComponent(toValue(id))}/${action}`;
  return {
    reply: useHuvelaCommand<{ body: string }, RequestResult>('POST', path('replies')),
    ask: useHuvelaCommand<{ body: string }, RequestResult>('POST', path('ask')),
    note: useHuvelaCommand<{ body: string }, RequestResult>('POST', path('notes')),
    hold: useHuvelaCommand<{ reason: string }, RequestResult>('POST', path('hold')),
    resume: useHuvelaCommand<Record<string, never>, RequestResult>('POST', path('resume')),
    resolve: useHuvelaCommand<{ code: string; body: string }, RequestResult>('POST', path('resolve')),
    cancel: useHuvelaCommand<{ reason: string }, RequestResult>('POST', path('cancel')),
    deliver: useHuvelaCommand<{ messageId: string; method: string; outcome: string }, RequestResult>('POST', path('deliveries')),
    priority: useHuvelaCommand<{ priority: 'normal' | 'urgent'; reason: string }, RequestResult>('POST', path('priority')),
  };
}

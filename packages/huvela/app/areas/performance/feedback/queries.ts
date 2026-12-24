/**
 * The `feedback` group's reads and commands for the screens: one composable per route of
 * `/api/huvela/ui/performance/feedback`.
 */
import { type MaybeRefOrGetter, toValue } from 'vue';
import { type HuvelaQuery, type QueryParams, useHuvelaCommand, useHuvelaQuery } from '../../../kernel/screens';
import type {
  FeedbackCounts, FeedbackItem, FeedbackOptions, FeedbackView, ModerationOutcome, ModerationQueue, MyRequests, RecipientView, ReportReason, RequestInput,
  RequestView, SendInput,
} from './types';

const BASE = '/api/huvela/ui/performance/feedback';
const id = (value: MaybeRefOrGetter<string>) => encodeURIComponent(toValue(value));

/** The viewer's own Feedback, received and given; never "empty" (the section adds its requests to decide that). */
export function useFeedback(): HuvelaQuery<FeedbackView> {
  return useHuvelaQuery<FeedbackView>(`${BASE}/mine`);
}

/** One Person's Feedback as the viewer may read it (a manager: what the visibility gives them). */
export function useFeedbackFor(personId: MaybeRefOrGetter<string>): HuvelaQuery<FeedbackView> {
  return useHuvelaQuery<FeedbackView>(() => `${BASE}/people/${id(personId)}`, { isEmpty: view => view.received.length === 0 });
}

/** The requests the viewer made and the invitations addressed to them. */
export function useFeedbackRequests(): HuvelaQuery<MyRequests> {
  return useHuvelaQuery<MyRequests>(`${BASE}/requests`, { isEmpty: view => view.asked.length === 0 && view.invited.length === 0 });
}

/** The frameworks, visibilities and Competencies the composer offers. */
export function useFeedbackOptions(): HuvelaQuery<FeedbackOptions> {
  return useHuvelaQuery<FeedbackOptions>(`${BASE}/options`);
}

/** Who a Feedback to a Person would reach: their relationships and managers today. */
export function useFeedbackRecipient(personId: MaybeRefOrGetter<string>): HuvelaQuery<RecipientView> {
  return useHuvelaQuery<RecipientView>(() => `${BASE}/recipients/${id(personId)}`);
}

/** The reported Feedback a moderator reaches. */
export function useModerationQueue(): HuvelaQuery<ModerationQueue> {
  return useHuvelaQuery<ModerationQueue>(`${BASE}/moderation`, { isEmpty: queue => queue.items.length === 0 });
}

/** HR's counts for a period. */
export function useFeedbackCounts(period: MaybeRefOrGetter<QueryParams>): HuvelaQuery<FeedbackCounts> {
  return useHuvelaQuery<FeedbackCounts>(`${BASE}/counts`, { query: period });
}

/** Sending and asking. */
export function useFeedbackSend() {
  return {
    send: useHuvelaCommand<SendInput, FeedbackItem>('POST', BASE),
    request: useHuvelaCommand<RequestInput, RequestView>('POST', `${BASE}/requests`),
  };
}

/** The commands on one Feedback, by its id. */
export function useFeedbackCommands(feedbackId: MaybeRefOrGetter<string>) {
  const path = (action: string) => () => `${BASE}/items/${id(feedbackId)}${action ? `/${action}` : ''}`;
  return {
    edit: useHuvelaCommand<Partial<SendInput>, FeedbackItem>('PATCH', path('')),
    open: useHuvelaCommand<Record<string, never>, FeedbackItem>('POST', path('open')),
    withdraw: useHuvelaCommand<Record<string, never>, { id: string }>('POST', path('withdraw')),
    archive: useHuvelaCommand<{ archived: boolean }, FeedbackItem>('POST', path('archive')),
    report: useHuvelaCommand<{ reason: ReportReason; note: string | null }, { feedbackId: string }>('POST', path('report')),
  };
}

/** Declining one invitation. */
export function useDeclineInvitation(invitationId: MaybeRefOrGetter<string>) {
  return useHuvelaCommand<{ reason: string | null }, unknown>('POST', () => `${BASE}/invitations/${id(invitationId)}/decline`);
}

/** Deciding one reported Feedback. */
export function useModerate(itemId: MaybeRefOrGetter<string>) {
  return useHuvelaCommand<{ outcome: ModerationOutcome; reason: string | null }, { itemId: string }>('POST', () => `${BASE}/moderation/${id(itemId)}`);
}

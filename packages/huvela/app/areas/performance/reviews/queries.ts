/**
 * The `reviews` group's reads and commands for the screens: one composable per route of
 * `/api/huvela/ui/performance` about reviews and their forms.
 */
import { type MaybeRefOrGetter, toValue } from 'vue';
import { type HuvelaQuery, useHuvelaCommand, useHuvelaQuery } from '../../../kernel/screens';
import type {
  AnswerValue, ConclusionResult, DeclineReason, DraftSaved, FormScreen, HistoryEntry, MyReviewRow, ReviewView, Submitted, TeamReviewRow, WorkItem,
} from './types';

const BASE = '/api/huvela/ui/performance';
const id = (value: MaybeRefOrGetter<string>) => encodeURIComponent(toValue(value));

/** Forms to write, Conclusions to write and results to release, in due order. */
export function useMyPerformanceWork(): HuvelaQuery<WorkItem[]> {
  return useHuvelaQuery<WorkItem[]>(`${BASE}/my-work`);
}

/** The viewer's own reviews, newest first. */
export function useMyReviews(): HuvelaQuery<MyReviewRow[]> {
  return useHuvelaQuery<MyReviewRow[]>(`${BASE}/my-reviews`);
}

/** The reviews the viewer conducts as Reviewing Manager. */
export function useTeamReviews(): HuvelaQuery<TeamReviewRow[]> {
  return useHuvelaQuery<TeamReviewRow[]>(`${BASE}/team-reviews`);
}

/** One review, as the viewer's role sees it at its stage; another's is "not found". */
export function useReview(reviewId: MaybeRefOrGetter<string>): HuvelaQuery<ReviewView> {
  return useHuvelaQuery<ReviewView>(() => `${BASE}/reviews/${id(reviewId)}`);
}

/** The released reviews of a Person the viewer may see. */
export function useHistory(personId: MaybeRefOrGetter<string>): HuvelaQuery<HistoryEntry[]> {
  return useHuvelaQuery<HistoryEntry[]>(() => `${BASE}/history/${id(personId)}`, { isEmpty: rows => rows.length === 0 });
}

/** One of the viewer's forms with its draft. */
export function useReviewForm(raterId: MaybeRefOrGetter<string>): HuvelaQuery<FormScreen> {
  return useHuvelaQuery<FormScreen>(() => `${BASE}/forms/${id(raterId)}`);
}

/** The commands of one form: the server draft, the submission and taking it back. */
export function useFormCommands(raterId: MaybeRefOrGetter<string>) {
  return {
    saveDraft: useHuvelaCommand<{ answers: Record<string, AnswerValue>; recognitionIds?: string[]; expectedVersion: number }, DraftSaved>('PUT', () => `${BASE}/forms/${id(raterId)}/draft`),
    submit: useHuvelaCommand<{ answers: Record<string, AnswerValue>; recognitionIds?: string[] }, Submitted>('POST', () => `${BASE}/forms/${id(raterId)}/submit`),
    reopen: useHuvelaCommand<Record<string, never>, { raterId: string; state: string }>('POST', () => `${BASE}/forms/${id(raterId)}/reopen`),
    notice: useHuvelaCommand<Record<string, never>, { raterId: string }>('POST', () => `${BASE}/forms/${id(raterId)}/notice`),
    declineRating: useHuvelaCommand<{ reason: DeclineReason }, { raterId: string }>('POST', () => `${BASE}/forms/${id(raterId)}/decline-rating`),
  };
}

type Nominees = { nominees?: { personId: string; relation: 'peer' | 'other'; acceptWarnings?: boolean }[] };

export function useResultCommands(reviewId: MaybeRefOrGetter<string>) {
  const path = (action: string) => `${BASE}/reviews/${id(reviewId)}/${action}`;
  return {
    contest: useHuvelaCommand<{ ground: string; text: string; files?: { name: string; content: string }[] }, { caseId: string }>('POST', () => path('contest')),
    amend: useHuvelaCommand<{ reason: string; changes: { summary?: string; finalRating?: string }; note?: string }, { resultVersionId: string }>('POST', () => path('amend')),
    decide: useHuvelaCommand<{ caseId: string; caseVersion: number; reasoning: string; changes: { summary?: string; finalRating?: string }; reassess: boolean; uphold: boolean }, { caseId: string }>('POST', `${BASE}/contest-decision`),
  };
}

export function useRaterCommands(reviewId: MaybeRefOrGetter<string>, raterId: MaybeRefOrGetter<string>) {
  const path = (action: string) => `${BASE}/reviews/${id(reviewId)}/${action}`;
  return {
    propose: useHuvelaCommand<Nominees, { reviewId: string }>('POST', () => path('propose-raters')),
    confirm: useHuvelaCommand<Nominees, { reviewId: string }>('POST', () => path('confirm-raters')),
    remove: useHuvelaCommand<Record<string, never>, { raterId: string }>('POST', () => `${BASE}/forms/${id(raterId)}/remove`),
    redact: useHuvelaCommand<{ handle: string; reason: string }, { reviewId: string }>('POST', () => path('redact-comment')),
  };
}

export function useNomineeOptions(reviewId: MaybeRefOrGetter<string>, search: MaybeRefOrGetter<string>) {
  return useHuvelaQuery<{ personId: string; displayName: string }[]>(() => `${BASE}/reviews/${id(reviewId)}/nominees?text=${id(search)}`);
}

/** The commands about one review: Conclusion, release, acknowledgement, and HR handing a form back. */
export function useReviewCommands(reviewId: MaybeRefOrGetter<string>) {
  return {
    conclude: useHuvelaCommand<{ summary: string; decidedRating: string | null; justification: string | null; potential?: { rating: string; answers: Record<string, number>; justification: string } }, ConclusionResult>('POST', () => `${BASE}/reviews/${id(reviewId)}/conclusion`),
    openCalibration: useHuvelaCommand<Record<string, never>, { reviewId: string }>('POST', () => `${BASE}/reviews/${id(reviewId)}/open-calibration`),
    waiveCalibration: useHuvelaCommand<{ action: 'waive'; reviewId: string; reason: string }, { reviewId: string }>('POST', `${BASE}/calibration`),
    release: useHuvelaCommand<{ conversationHeldOn: string | null }, { resultVersionId: string }>('POST', () => `${BASE}/reviews/${id(reviewId)}/release`),
    acknowledge: useHuvelaCommand<{ contentHash: string; confirmed: boolean; reply: string | null; locale: string | null }, unknown>('POST', () => `${BASE}/reviews/${id(reviewId)}/acknowledge`),
    decline: useHuvelaCommand<{ reply: string | null }, unknown>('POST', () => `${BASE}/reviews/${id(reviewId)}/decline`),
  };
}

/** HR hands a submitted form back with a reason (send the rater's version). */
export function useReturnSubmission() {
  let raterId = '';
  const command = useHuvelaCommand<{ reason: string }, Submitted>('POST', () => `${BASE}/forms/${encodeURIComponent(raterId)}/return`);
  return {
    get pending() {
      return command.pending;
    },
    get message() {
      return command.message;
    },
    run(target: { raterId: string; version: number }, reason: string) {
      raterId = target.raterId;
      return command.run({ reason }, { expectedVersion: target.version });
    },
  };
}

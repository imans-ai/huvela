/**
 * The onboarding group's reads and commands for the screens: one composable per route of
 * `/api/huvela/ui/journeys/onboarding`.
 */
import { type MaybeRefOrGetter, toValue } from 'vue';
import { useHuvelaCommand, useHuvelaQuery } from '../../../kernel/screens';
import type {
  BriefChanged, BriefFields, CheckInChanged, MyOnboarding, OnboardingView, SkipReason, TrialOutcome, TrialReviewChanged, TrialReviewState, TrialReviewView,
} from './types';

const BASE = '/api/huvela/ui/journeys/onboarding';

/** The onboarding records of one Journey, as the viewer may see them. */
export function useOnboarding(journeyId: MaybeRefOrGetter<string>) {
  return useHuvelaQuery<OnboardingView>(BASE, { query: () => ({ journeyId: toValue(journeyId) }) });
}

/** The onboardings the viewer takes part in. */
export function useMyOnboardings() {
  return useHuvelaQuery<MyOnboarding[]>(`${BASE}/mine`, { isEmpty: rows => rows.length === 0 });
}

/** HR's worklist of Trial Reviews: open and recommended by default. */
export function useTrialReviews(state: MaybeRefOrGetter<TrialReviewState | null> = null) {
  return useHuvelaQuery<TrialReviewView[]>(`${BASE}/trial-reviews`, { query: () => ({ state: toValue(state) ?? undefined }), isEmpty: rows => rows.length === 0 });
}

export interface AttentionPointBody {
  readonly topic: string;
  readonly note: string;
  readonly followUpOn: string | null;
}

/** Every onboarding command the screens send, by route. */
export function useOnboardingCommands() {
  return {
    saveBrief: useHuvelaCommand<BriefFields & { journeyId: string }, BriefChanged>('POST', `${BASE}/brief`),
    releaseBrief: useHuvelaCommand<{ journeyId: string }, BriefChanged>('POST', `${BASE}/release`),
    chooseBuddy: useHuvelaCommand<{ journeyId: string; personId: string }, { journeyId: string; personId: string; version: number }>('POST', `${BASE}/buddy`),
    holdCheckIn: useHuvelaCommand<{ checkInId: string; notes: string | null; heldOn?: string | null; attentionPoints?: AttentionPointBody[] }, CheckInChanged>('POST', `${BASE}/check-ins/hold`),
    skipCheckIn: useHuvelaCommand<{ checkInId: string; reason: SkipReason; note: string | null }, CheckInChanged>('POST', `${BASE}/check-ins/skip`),
    recommend: useHuvelaCommand<{ trialReviewId: string; outcome: TrialOutcome; extendTo: string | null; note: string | null; resultVersionId?: string }, TrialReviewChanged>('POST', `${BASE}/trial-reviews/recommend`),
  };
}

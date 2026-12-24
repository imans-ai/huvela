/**
 * Pure helpers of the onboarding screens: the markers of an onboarding on a day ruler (the
 * First-day Brief on the start date, each Check-in on its due or held day, each trial term on its
 * end) and the ruler's range, ten days before the start to five days after the last marker or
 * ninety-five days after the start, whichever is later.
 */
import type { CheckInState, OnboardingView, TrialReviewState } from './types';

export function addDays(date: string, days: number): string {
  const at = new Date(`${date}T00:00:00Z`);
  at.setUTCDate(at.getUTCDate() + days);
  return at.toISOString().slice(0, 10);
}

export interface CheckInMarker {
  readonly id: string;
  readonly on: string;
  readonly milestone: number;
  readonly state: CheckInState | null;
  readonly overdue: boolean;
}

export interface TrialMarker {
  readonly id: string;
  readonly on: string;
  readonly sequence: number;
  readonly state: TrialReviewState;
}

export interface OnboardingMarkers {
  readonly start: string | null;
  readonly checkIns: readonly CheckInMarker[];
  readonly trialTerms: readonly TrialMarker[];
  readonly range: { readonly from: string; readonly to: string } | null;
}

/** The markers the viewer may see, in date order, and the ruler that holds them; no range without a start date. */
export function onboardingMarkers(view: Pick<OnboardingView, 'startDate' | 'checkIns' | 'trialReviews'>): OnboardingMarkers {
  const checkIns = (view.checkIns ?? [])
    .flatMap((item) => {
      const on = item.state === 'held' && item.heldOn ? item.heldOn : item.dueOn;
      return on ? [{ id: item.id, on, milestone: item.milestone, state: item.state, overdue: item.overdue }] : [];
    })
    .sort((a, b) => a.on.localeCompare(b.on));
  const trialTerms = (view.trialReviews ?? [])
    .map(review => ({ id: review.id, on: review.termEnd, sequence: review.sequence, state: review.state }))
    .sort((a, b) => a.on.localeCompare(b.on));
  const start = view.startDate;
  if (!start) return { start: null, checkIns, trialTerms, range: null };
  const days = [...checkIns.map(marker => marker.on), ...trialTerms.map(marker => marker.on)];
  const from = [addDays(start, -10), ...days].sort()[0]!;
  const to = [addDays(start, 95), ...days.map(day => addDays(day, 5))].sort().at(-1)!;
  return { start, checkIns, trialTerms, range: { from, to } };
}

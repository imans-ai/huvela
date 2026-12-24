/**
 * The onboarding screens' pure helpers (`app/areas/journeys/onboarding/shapes.ts`): the markers of
 * an onboarding on the day ruler (each Check-in on its due day, or the day it was held; each trial
 * term on its end) and the ruler's range.
 */
import { describe, expect, it } from 'vitest';
import { addDays, onboardingMarkers } from '../../app/areas/journeys/onboarding/shapes';
import type { CheckInView, TrialReviewView } from '../../app/areas/journeys/onboarding/types';

const checkIn = (milestone: number, values: Partial<CheckInView> = {}): CheckInView => ({
  id: `c-${milestone}`, milestone, required: milestone === 30 || milestone === 90, dueOn: addDays('2026-11-02', milestone), overdue: false, state: 'scheduled', heldOn: null,
  skipReason: null, skipNote: null, managerNotes: null, newcomerNotes: null, notesHidden: false, attentionPoints: [], version: 1, ...values,
});

const review = (termEnd: string, sequence: number): TrialReviewView => ({
  id: `t-${sequence}`, relationshipId: 'r', personId: 'p', personName: 'Nilo', termEnd, sequence, state: 'open', decideBy: addDays(termEnd, -3), recommendation: null, extendTo: null,
  recommendationNote: null, recommendedAt: null, approvalCaseId: null, outcome: null, decidedAt: null, movementId: null, escalated: false, journeyId: 'j', link: null, version: 1,
});

describe('onboarding markers', () => {
  it('places each Check-in on its due day, or on the day it was held, in date order', () => {
    const markers = onboardingMarkers({
      startDate: '2026-11-02',
      checkIns: [checkIn(30), checkIn(7, { state: 'held', heldOn: '2026-11-12' }), checkIn(90)],
      trialReviews: null,
    });
    expect(markers.checkIns.map(marker => [marker.milestone, marker.on])).toEqual([[7, '2026-11-12'], [30, '2026-12-02'], [90, '2027-01-31']]);
    expect(markers.trialTerms).toEqual([]);
  });

  it('spans ten days before the start to five after the last marker, at least 95 days after the start', () => {
    const short = onboardingMarkers({ startDate: '2026-11-02', checkIns: [checkIn(7)], trialReviews: [review('2026-12-01', 1)] });
    expect(short.range).toEqual({ from: '2026-10-23', to: '2027-02-05' });
    const long = onboardingMarkers({ startDate: '2026-11-02', checkIns: [], trialReviews: [review('2027-03-01', 2), review('2026-12-01', 1)] });
    expect(long.trialTerms.map(marker => marker.sequence)).toEqual([1, 2]);
    expect(long.range).toEqual({ from: '2026-10-23', to: '2027-03-06' });
  });

  it('has no ruler without a start date and shows nothing the viewer may not see', () => {
    expect(onboardingMarkers({ startDate: null, checkIns: null, trialReviews: null })).toEqual({ start: null, checkIns: [], trialTerms: [], range: null });
  });
});

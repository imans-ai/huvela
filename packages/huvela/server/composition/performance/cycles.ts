/**
 * Composition registration of operation group `cycles` of the `performance` area: the core anchors
 * of the `ReviewAnchor` registry (`admission`, `anniversary`, `trial_term_end`); the due work
 * `performance.reviewOpens` (a pending review opens on its day) and `performance.programmeSweep`
 * (the daily enrolment of an active programme); the reactions that enrol or re-date a
 * relationship's programme reviews when it is confirmed or a Movement is applied to it, and cancel
 * its pending ones when it is cancelled; and the people area's answer to the trial terms port (the
 * trial term the contract terms carry on a date). Run at boot by
 * `server/composition/performance.ts`, in the group order.
 */
import {
  CORE_ANCHORS, cancelPendingOf, openEnrolledReview, programmeSweepWork, reviewOpensWork, sweepProgramme, syncRelationshipEnrolment,
} from '../../areas/performance';
import { registerReviewAnchor, serveProgrammeTrialTerms } from '../../areas/performance/ports';
import { type ContractTermsFact, facts, movementApplied, relationshipCancelled, relationshipConfirmed } from '../../areas/people';
import { subscribe } from '../../kernel/outbox';
import { registerWorkHandler } from '../../kernel/scheduler';

const CONTRACT_TERMS = 'contract_terms';
/** The pack's subtype of a trial contract (the people area's term rules). */
const TRIAL_SUBTYPE = 'trial';

export function register(): void {
  for (const anchor of CORE_ANCHORS) registerReviewAnchor(anchor);
  registerWorkHandler(reviewOpensWork, async (ctx, work) => openEnrolledReview(ctx, work.payload.reviewId));
  registerWorkHandler(programmeSweepWork, async (ctx, work) => {
    await sweepProgramme(ctx, work.payload.programmeId);
  });
  subscribe(relationshipConfirmed, {
    name: 'performance.enrolOnConfirm',
    handle: async (ctx, event) => syncRelationshipEnrolment(ctx, event.data.relationshipId),
  });
  subscribe(movementApplied, {
    name: 'performance.enrolOnMovement',
    handle: async (ctx, event) => syncRelationshipEnrolment(ctx, event.data.relationshipId),
  });
  subscribe(relationshipCancelled, {
    name: 'performance.cancelOnRelationshipCancelled',
    handle: async (ctx, event) => cancelPendingOf(ctx, event.data.relationshipId),
  });
  serveProgrammeTrialTerms({
    async trialOn(ctx, input) {
      const view = await facts(ctx, { relationshipId: input.relationshipId, date: input.on, groups: [CONTRACT_TERMS] }).catch(() => null);
      const reading = view?.groups[CONTRACT_TERMS];
      if (!reading || reading.state === 'unknown') return 'unknown';
      if (reading.state === 'not_applicable') return null;
      const terms = reading.value as ContractTermsFact;
      if (terms.contractType !== 'fixed_term' || terms.contractSubtype !== TRIAL_SUBTYPE || terms.plannedEnd === null) return null;
      return { end: terms.plannedEnd, sequence: terms.extensions.length + 1 };
    },
  });
}

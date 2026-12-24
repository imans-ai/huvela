/**
 * Composition registration of operation group `reviews` of the `compensation` area (ADR 0061, ADR
 * 0062, ADR 0175): its subject kinds and due work, and what ties it to the modules it does not own:
 *
 * - the population kind `compensation.review_assignment` of the planners' area Grants;
 * - the Request Type `compensation.decision_package` and the authority kind of the same name, by
 *   which an approved package authorises each of its rows' Movements;
 * - the reactions to the people area's events: an authority that ended unused sends its row to the
 *   stale worklist, an applied Movement lands the row that waited for an Acceptance, and a Movement
 *   of a participant of an open review is listed for reconciliation.
 *
 * Performance and Goals are read under the review actor's own access.
 *
 * Run at boot by `server/composition/compensation.ts`, in the group order.
 */
import { registerPopulationKind } from '../../kernel/access';
import { registerRequestType } from '../../kernel/approvals';
import { registerSheet } from '../../kernel/import';
import { subscribe } from '../../kernel/outbox';
import { Instant } from '../../kernel/time';
import {
  decisionPackageAuthority, decisionPackageRequestType, onMovementForReviews, onReviewAuthorityEnded, registerCompensationReviews, registerReviewReleaseCutOff, reviewAssignment, reviewProposalSheet,
} from '../../areas/compensation';
import { type GoalResultsPort, type PerformanceSignalPort, registerGoalResults, registerPerformanceSignal } from '../../areas/compensation/ports';
import { resultsFor } from '../../areas/goals';
import { payPeriods } from '../../areas/pay';
import { movementApplied, movementAuthorityEnded, registerAuthorityKind } from '../../areas/people';
import { RESULTS_READ, performanceResults } from '../../areas/performance';

export const goalsAdapter: GoalResultsPort = {
  async goalResults(ctx, { relationshipIds, period }) {
    const entries = await Promise.all(relationshipIds.map(async (relationshipId) => {
      const cycles = await resultsFor(ctx, { subject: { relationshipId }, period, detail: 'summary', allowProvisional: true });
      return [relationshipId, cycles.flatMap(({ goals }) => goals.map(({ ref, attainment, final }) => ({ ref, attainment, final })))] as const;
    }));
    return new Map(entries);
  },
};

export const performanceAdapter: PerformanceSignalPort = {
  async releasedResults(ctx, { relationshipIds, asOf }) {
    if (!ctx.can(RESULTS_READ)) return new Map(relationshipIds.map(id => [id, null]));
    const rows = await performanceResults.releasedResults(ctx, { relationshipIds, asOf: Instant.parse(`${asOf}T23:59:59.999Z`) });
    return new Map([...rows].map(([id, result]) => [id, result?.band && result.scaleVersion && !result.supersededBy
      ? { band: { ...result.band, label: result.band.label['pt-br'] ?? result.band.label.en ?? result.band.code }, scaleVersion: result.scaleVersion, resultVersionId: result.resultVersionId, releasedAt: result.releasedAt, contested: result.contested }
      : null]));
  },
  async recordUse(ctx, input) {
    await performanceResults.recordUse(ctx, { ...input, consumer: 'compensation' });
  },
};

export function register(): void {
  registerCompensationReviews();
  registerGoalResults(goalsAdapter);
  registerPerformanceSignal(performanceAdapter);
  registerPopulationKind(reviewAssignment);
  registerSheet(reviewProposalSheet);
  registerReviewReleaseCutOff(async (ctx, payScheduleId, effectiveDate) =>
    (await payPeriods(ctx, { payScheduleId, from: effectiveDate, to: effectiveDate }))[0]?.cutOff ?? null);
  registerRequestType(decisionPackageRequestType);
  registerAuthorityKind(decisionPackageAuthority);
  subscribe(movementAuthorityEnded, {
    name: 'compensation.reviewAuthorityEnded',
    handle: async (ctx, event) => {
      await onReviewAuthorityEnded(ctx, event.data);
    },
  });
  subscribe(movementApplied, {
    name: 'compensation.reviewMovementApplied',
    handle: async (ctx, event) => {
      await onMovementForReviews(ctx, event.data);
    },
  });
}

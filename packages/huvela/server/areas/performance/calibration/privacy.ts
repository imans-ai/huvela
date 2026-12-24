/**
 * Processing Registry declarations of operation group `calibration` of the `performance` area.
 * Spread into the area's `privacy.ts`.
 */
import { and, eq, inArray } from 'drizzle-orm';
import type { ProcessingDeclaration } from '../../../db/schema/columns';
import type { OperationContext } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import { performanceReview } from '../cycles/schema';
import { performanceConclusion, performanceResultVersion } from '../reviews/schema';
import { performanceCalibrationDecision as decision, performanceCalibrationSeen as seen, performanceCalibrationSession as session, performanceTalentPlacement as placement } from './schema';

async function exportTalent(ctx: OperationContext, personId: Id) {
  const organization = ctx.organization.id;
  const rows = await ctx.tx.select({ id: performanceReview.id }).from(performanceReview).where(and(eq(performanceReview.organizationId, organization), eq(performanceReview.personId, personId)));
  if (rows.length === 0) return { reviews: [] };
  const ids = rows.map(row => row.id);
  const conclusions = await ctx.tx.select({ reviewId: performanceConclusion.reviewId, revision: performanceConclusion.revision, potential: performanceConclusion.potential }).from(performanceConclusion)
    .where(and(eq(performanceConclusion.organizationId, organization), inArray(performanceConclusion.reviewId, ids)));
  const decisions = await ctx.tx.select({ reviewId: decision.reviewId, action: decision.action, previous: decision.previous, value: decision.value,
    reason: decision.reason, recordedAt: decision.recordedAt, proposedBy: decision.proposedBy, facilitator: session.facilitator }).from(decision)
    .leftJoin(session, and(eq(session.organizationId, decision.organizationId), eq(session.id, decision.sessionId)))
    .where(and(eq(decision.organizationId, organization), inArray(decision.reviewId, ids)));
  const placements = await ctx.tx.select({ reviewId: performanceResultVersion.reviewId, number: performanceResultVersion.number, matrixId: placement.matrixId,
    cell: placement.placement, potential: placement.potentialCode, asOf: placement.asOf }).from(placement)
    .innerJoin(performanceResultVersion, and(eq(placement.organizationId, performanceResultVersion.organizationId), eq(placement.resultVersionId, performanceResultVersion.id)))
    .where(and(eq(placement.organizationId, organization), inArray(performanceResultVersion.reviewId, ids)));
  return { conclusions, placements, decisions: decisions.map(({ proposedBy, facilitator, ...entry }) => ({ ...entry, proposerRole: facilitator === null ? 'operator' : facilitator === proposedBy ? 'facilitator' : 'participant' })) };
}

export const privacy = [{
  activity: 'performance.talent', purposeKey: 'huvela.performance.calibration.privacy',
  dataClasses: ['talent', 'performance', 'directory'], tables: [performanceConclusion, decision, seen, placement, session],
  legalBasis: 'legitimate_interest', retention: 'labour.records', export: exportTalent,
}] as const satisfies readonly ProcessingDeclaration<OperationContext>[];

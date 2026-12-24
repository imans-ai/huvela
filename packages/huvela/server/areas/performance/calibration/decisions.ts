import { and, asc, eq } from 'drizzle-orm';
import type { CommandContext, OperationContext } from '../../../kernel/http';
import { type Id, newId } from '../../../kernel/ids';
import { recordAuditEvent } from '../../../kernel/audit';
import { LocalDate } from '../../../kernel/time';
import type { performanceReview } from '../cycles/schema';
import type { performanceConclusion } from '../reviews/schema';
import { actorLabel, refuse, reviewKind } from '../templates/common';
import { matrixOf } from '../templates/talent';
import { place } from './domain/matrix';
import { performanceCalibrationDecision as decision, performanceCalibrationSeen as seen, performanceTalentPlacement as placement } from './schema';

export type Review = typeof performanceReview.$inferSelect;
export type Conclusion = typeof performanceConclusion.$inferSelect;
export type Decision = typeof decision.$inferSelect;

export async function decisionsOf(ctx: OperationContext, conclusionId: Id) {
  return ctx.tx.select().from(decision).where(and(eq(decision.organizationId, ctx.organization.id), eq(decision.conclusionId, conclusionId)))
    .orderBy(asc(decision.recordedAt), asc(decision.id));
}

export function effectiveRatings(conclusion: Conclusion, trail: readonly Decision[]) {
  let overall: string | null = null;
  let potential = conclusion.potential?.rating ?? null;
  for (const entry of trail) {
    if (entry.action === 'overall') overall = entry.value;
    if (entry.action === 'potential') potential = entry.value;
  }
  return { calibrated: overall, overall: overall ?? conclusion.decidedCode, potential };
}

export const changed = (trail: readonly Decision[]) => trail.some(entry => entry.action === 'overall' || entry.action === 'potential');

export async function appendDecision(ctx: CommandContext, review: Review, conclusionId: Id, input: Pick<Decision, 'action' | 'sessionId' | 'previous' | 'value' | 'proposedBy' | 'reason'>) {
  const id = newId();
  await ctx.tx.insert(decision).values({ ...input, id, reviewId: review.id, conclusionId, organizationId: ctx.organization.id, recordedAt: ctx.clock.now(), recordedBy: actorLabel(ctx) });
  await recordAuditEvent(ctx, {
    action: 'performance.calibration.decision_recorded', subject: { kind: reviewKind, id: review.id, personId: review.personId, legalEntityId: review.legalEntityId },
    changes: [{ table: decision, id, fields: [decision.action, decision.previous, decision.value, decision.reason, decision.proposedBy] }],
  });
}

export async function hasSeenCalibration(ctx: OperationContext, review: Review, conclusionId: Id) {
  if (!review.reviewingManagerPersonId) return false;
  const [row] = await ctx.tx.select({ id: seen.id }).from(seen).where(and(eq(seen.organizationId, ctx.organization.id), eq(seen.conclusionId, conclusionId), eq(seen.manager, review.reviewingManagerPersonId)));
  return Boolean(row);
}

export async function markCalibrationSeen(ctx: CommandContext, review: Review, conclusionId: Id, manager: Id) {
  const id = newId();
  const [inserted] = await ctx.tx.insert(seen).values({ id, organizationId: ctx.organization.id, reviewId: review.id, conclusionId, manager, seenAt: ctx.clock.now() }).onConflictDoNothing().returning();
  await recordAuditEvent(ctx, {
    action: 'performance.calibration.change_opened', subject: { kind: reviewKind, id: review.id, personId: review.personId },
    changes: inserted ? [{ table: seen, id, fields: [seen.seenAt, seen.manager] }] : [],
  });
}

export async function derivePlacement(ctx: CommandContext, input: { matrixId: string; resultVersionId: Id; overall: string | null; potential: string | null; calibrated: boolean }, review: Review) {
  const matrix = await matrixOf(ctx, input.matrixId);
  const id = newId();
  await ctx.tx.insert(placement).values({ id, organizationId: ctx.organization.id, resultVersionId: input.resultVersionId, matrixId: matrix.id,
    placement: place(matrix.definition, input.overall, input.potential), potentialCode: input.potential, asOf: LocalDate.parse(ctx.clock.now().slice(0, 10)), calibrated: input.calibrated });
  await recordAuditEvent(ctx, {
    action: 'performance.talent_placement.derived', subject: { kind: reviewKind, id: review.id, personId: review.personId, legalEntityId: review.legalEntityId },
    changes: [{ table: placement, id, fields: [placement.placement, placement.potentialCode] }],
  });
}

export function requiredText(value: unknown, field: string, max = 5000) {
  const text = typeof value === 'string' ? value.trim() : '';
  if (!text || text.length > max) throw refuse('invalid_input', 'calibration_text_required', [field]);
  return text;
}

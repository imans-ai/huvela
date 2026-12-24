import { and, eq } from 'drizzle-orm';
import { recordAuditEvent } from '../../../kernel/audit';
import type { CommandContext, OperationContext } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import { findCycle } from '../cycles/cycles';
import { refuse, reviewKind } from '../templates/common';
import type { TemplateDefinition } from '../templates/domain/definition';
import type { GoalSnapshot } from '../templates/domain/goals';
import { goalsSource } from '../templates/goals-source';
import { performanceReviewGoalSnapshot as snapshots } from './schema';

export async function goalSnapshotOf(ctx: OperationContext, reviewId: Id) {
  const [row] = await ctx.tx.select({ takenAt: snapshots.takenAt, snapshot: snapshots.snapshot }).from(snapshots)
    .where(and(eq(snapshots.organizationId, ctx.organization.id), eq(snapshots.reviewId, reviewId)));
  return row ?? null;
}

export async function captureGoals(ctx: OperationContext, input: { cycleId: Id; relationshipId: Id; definition: TemplateDefinition }): Promise<GoalSnapshot | null> {
  if (!input.definition.sections.some(section => section.instrument === 'goals')) return null;
  const adapter = goalsSource(ctx);
  if (!adapter) throw refuse('domain_rule_violated', 'goals_unavailable');
  const cycle = await findCycle(ctx, input.cycleId);
  return adapter.assessmentSnapshot(ctx, { relationshipId: input.relationshipId, period: { from: cycle.periodFrom, to: cycle.periodTo } });
}

export async function storeGoalSnapshot(ctx: CommandContext, review: { id: Id; personId: Id; relationshipId: Id; legalEntityId: Id }, snapshot: GoalSnapshot, refresh = false): Promise<void> {
  const takenAt = ctx.clock.now();
  const [saved] = await ctx.tx.insert(snapshots).values({ organizationId: ctx.organization.id, reviewId: review.id, takenAt, snapshot })
    .onConflictDoUpdate({ target: [snapshots.organizationId, snapshots.reviewId], set: { takenAt, snapshot } }).returning({ id: snapshots.id });
  await recordAuditEvent(ctx, {
    action: refresh ? 'performance.review.goals_refreshed' : 'performance.review.goals_captured',
    changes: [{ table: snapshots, id: saved!.id, fields: [snapshots.takenAt, snapshots.snapshot] }],
    subject: { kind: reviewKind, id: review.id, personId: review.personId, employmentRelationshipId: review.relationshipId, legalEntityId: review.legalEntityId },
  });
}

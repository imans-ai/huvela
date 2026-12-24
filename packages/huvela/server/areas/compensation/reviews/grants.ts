/**
 * The planners' area Grants (ADR 0061). Launching a review issues, for each
 * planner, one temporary Grant of the compensation planner reference profile per Legal Entity of
 * the rows they plan, over the population kind `compensation.review_assignment` (`{ reviewId,
 * plannerId }`: the rows of the planner's budget units and the units below them, never their own)
 * and bound to the review, so it opens that review's rows only. A reassignment issues the new
 * planner's and ends the old planner's when they plan nothing else; closing or cancelling the
 * review ends them all. The launcher is recorded as the grantor; the access kernel refuses a Grant
 * to the launcher themself, which the launch checks first. Internal to the group.
 */
import { and, eq } from 'drizzle-orm';
import { endAreaGrant, endAreaGrants, issueAreaGrant } from '../../../kernel/access';
import type { CommandContext } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import { LocalDate } from '../../../kernel/time';
import { subtreeOf } from './domain/hierarchy';
import { PLANNER_PROFILE, REVIEW_ASSIGNMENT, reviewKind, reviewToday } from './kinds';
import { nodesOf } from './population';
import { compensationReviewBudgetUnit } from './schema';
import type { BudgetUnitRow, ParticipantRow, ReviewRow } from './store';

/** Days a planner's Grant runs past the later of the release and effective dates, as a backstop; closing ends it before. */
const GRACE_DAYS = 90;

const until = (review: Pick<ReviewRow, 'releaseDate' | 'effectiveDate'>) => LocalDate.addDays(LocalDate.max(review.releaseDate, review.effectiveDate), GRACE_DAYS);

/** The Legal Entities of the rows a unit's planner plans: the unit's subtree, without the planner's own rows. */
function entitiesOf(unit: BudgetUnitRow, units: readonly BudgetUnitRow[], participants: readonly ParticipantRow[]): Id[] {
  const subtree = subtreeOf(nodesOf(units), unit.id);
  const entities = participants
    .filter(row => row.state === 'included' && subtree.has(row.budgetUnitId) && row.personId !== unit.plannerPersonId)
    .map(row => row.legalEntityId);
  return [...new Set(entities)].sort();
}

/** Issues (idempotently) the Grants of one unit's planner and records them on the unit. */
export async function issueUnitGrants(ctx: CommandContext, review: ReviewRow, unit: BudgetUnitRow, units: readonly BudgetUnitRow[], participants: readonly ParticipantRow[]): Promise<readonly Id[]> {
  const grantIds: Id[] = [];
  for (const legalEntityId of entitiesOf(unit, units, participants)) {
    const { grantId } = await issueAreaGrant(ctx, {
      holder: { personId: unit.plannerPersonId },
      profile: PLANNER_PROFILE,
      population: { kind: REVIEW_ASSIGNMENT, ref: { reviewId: review.id, plannerId: unit.plannerPersonId } },
      resource: { kind: reviewKind, id: review.id },
      legalEntityId,
      validFrom: reviewToday(ctx),
      validTo: until(review),
      reason: review.name,
    });
    grantIds.push(grantId);
  }
  const merged = [...new Set([...unit.grantIds, ...grantIds])];
  if (merged.length !== unit.grantIds.length) {
    await ctx.tx.update(compensationReviewBudgetUnit)
      .set({ grantIds: merged })
      .where(and(eq(compensationReviewBudgetUnit.organizationId, ctx.organization.id), eq(compensationReviewBudgetUnit.id, unit.id)));
  }
  return merged;
}

/** Ends the Grants recorded on a unit, unless its planner still plans another unit of the review. */
export async function endUnitGrants(ctx: CommandContext, unit: BudgetUnitRow, units: readonly BudgetUnitRow[], reason: string): Promise<void> {
  const stillPlans = units.some(other => other.id !== unit.id && other.plannerPersonId === unit.plannerPersonId);
  if (stillPlans) return;
  for (const grantId of unit.grantIds) await endAreaGrant(ctx, { grantId, reason });
  await ctx.tx.update(compensationReviewBudgetUnit)
    .set({ grantIds: [] })
    .where(and(eq(compensationReviewBudgetUnit.organizationId, ctx.organization.id), eq(compensationReviewBudgetUnit.id, unit.id)));
}

/** Ends every Grant the review issued (closing, cancelling). */
export async function endReviewGrants(ctx: CommandContext, review: Pick<ReviewRow, 'id'>, reason: string): Promise<number> {
  return (await endAreaGrants(ctx, { resource: { kind: reviewKind, id: review.id }, reason })).ended.length;
}

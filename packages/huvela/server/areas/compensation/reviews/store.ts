/**
 * Row access of the `reviews` group: find and lock a review and its parts, update with the next
 * version, and the audit subjects. Internal to the group; every read here runs without access
 * projection, so only commands and the group's own access-checked reads call it.
 */
import { and, asc, eq, inArray } from 'drizzle-orm';
import type { CommandContext, OperationContext } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import { notFound, participantKind, refuse, reviewKind } from './kinds';
import {
  type ReviewState, compensationReview, compensationReviewBudgetUnit, compensationReviewParticipant, compensationReviewPool, compensationReviewSheet,
} from './schema';

export type ReviewRow = typeof compensationReview.$inferSelect;
export type BudgetUnitRow = typeof compensationReviewBudgetUnit.$inferSelect;
export type PoolRow = typeof compensationReviewPool.$inferSelect;
export type ParticipantRow = typeof compensationReviewParticipant.$inferSelect;
export type SheetRow = typeof compensationReviewSheet.$inferSelect;

type Mutable<T> = Partial<Omit<T, 'id' | 'organizationId' | 'createdAt' | 'version'>>;

export async function findReview(ctx: OperationContext, id: Id, options: { lock?: boolean } = {}): Promise<ReviewRow> {
  const query = ctx.tx.select().from(compensationReview)
    .where(and(eq(compensationReview.organizationId, ctx.organization.id), eq(compensationReview.id, id)));
  const [row] = options.lock ? await query.for('update') : await query;
  if (!row) throw notFound('compensation_review');
  return row;
}

/** Refuses unless the review is in one of the states. */
export function requireState(review: Pick<ReviewRow, 'state'>, states: readonly ReviewState[]): void {
  if (!states.includes(review.state)) throw refuse('domain_rule_violated', 'review_state', null, { state: review.state });
}

export async function updateReview(ctx: CommandContext, row: ReviewRow, values: Mutable<ReviewRow>): Promise<ReviewRow> {
  const [updated] = await ctx.tx.update(compensationReview)
    .set({ ...values, version: row.version + 1 })
    .where(and(eq(compensationReview.organizationId, ctx.organization.id), eq(compensationReview.id, row.id)))
    .returning();
  return updated!;
}

export async function budgetUnitsOf(ctx: OperationContext, reviewId: Id): Promise<BudgetUnitRow[]> {
  return ctx.tx.select().from(compensationReviewBudgetUnit)
    .where(and(eq(compensationReviewBudgetUnit.organizationId, ctx.organization.id), eq(compensationReviewBudgetUnit.reviewId, reviewId)))
    .orderBy(asc(compensationReviewBudgetUnit.sort), asc(compensationReviewBudgetUnit.name));
}

export async function poolsOf(ctx: OperationContext, reviewId: Id): Promise<PoolRow[]> {
  return ctx.tx.select().from(compensationReviewPool)
    .where(and(eq(compensationReviewPool.organizationId, ctx.organization.id), eq(compensationReviewPool.reviewId, reviewId)));
}

export async function sheetsOf(ctx: OperationContext, reviewId: Id): Promise<SheetRow[]> {
  return ctx.tx.select().from(compensationReviewSheet)
    .where(and(eq(compensationReviewSheet.organizationId, ctx.organization.id), eq(compensationReviewSheet.reviewId, reviewId)));
}

export async function participantsOf(ctx: OperationContext, reviewId: Id, options: { ids?: readonly Id[]; lock?: boolean } = {}): Promise<ParticipantRow[]> {
  const query = ctx.tx.select().from(compensationReviewParticipant)
    .where(and(
      eq(compensationReviewParticipant.organizationId, ctx.organization.id),
      eq(compensationReviewParticipant.reviewId, reviewId),
      options.ids ? inArray(compensationReviewParticipant.id, [...options.ids]) : undefined,
    ))
    .orderBy(asc(compensationReviewParticipant.createdAt), asc(compensationReviewParticipant.id));
  return options.lock ? query.for('update') : query;
}

export async function findParticipant(ctx: OperationContext, id: Id, options: { lock?: boolean } = {}): Promise<ParticipantRow> {
  const query = ctx.tx.select().from(compensationReviewParticipant)
    .where(and(eq(compensationReviewParticipant.organizationId, ctx.organization.id), eq(compensationReviewParticipant.id, id)));
  const [row] = options.lock ? await query.for('update') : await query;
  if (!row) throw notFound('compensation_review_participant');
  return row;
}

export async function updateParticipant(ctx: CommandContext, row: ParticipantRow, values: Mutable<ParticipantRow>): Promise<ParticipantRow> {
  const [updated] = await ctx.tx.update(compensationReviewParticipant)
    .set({ ...values, version: row.version + 1 })
    .where(and(eq(compensationReviewParticipant.organizationId, ctx.organization.id), eq(compensationReviewParticipant.id, row.id)))
    .returning();
  return updated!;
}

export async function updateSheet(ctx: CommandContext, row: SheetRow, values: Mutable<SheetRow>): Promise<SheetRow> {
  const [updated] = await ctx.tx.update(compensationReviewSheet)
    .set({ ...values, version: row.version + 1 })
    .where(and(eq(compensationReviewSheet.organizationId, ctx.organization.id), eq(compensationReviewSheet.id, row.id)))
    .returning();
  return updated!;
}

export const reviewSubject = (review: Pick<ReviewRow, 'id'>) => ({ kind: reviewKind, id: review.id });

export const participantSubject = (row: Pick<ParticipantRow, 'id' | 'personId' | 'legalEntityId' | 'relationshipId'>) => ({
  kind: participantKind,
  id: row.id,
  personId: row.personId,
  legalEntityId: row.legalEntityId,
  employmentRelationshipId: row.relationshipId,
});

/** The access subject of a write about one row of a review: the Grant must be bound to this review. */
export const writeSubject = (row: Pick<ParticipantRow, 'personId' | 'relationshipId' | 'legalEntityId' | 'reviewId'>) => ({
  personId: row.personId,
  relationshipId: row.relationshipId,
  legalEntityId: row.legalEntityId,
  resource: { kind: reviewKind, id: row.reviewId },
});

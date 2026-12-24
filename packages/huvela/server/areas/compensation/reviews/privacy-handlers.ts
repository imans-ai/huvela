/**
 * What the `reviews` group holds about a Person, for an access request (export), and how it is
 * disposed of (erase, called only by the privacy module's disposal path, for one Legal Entity's
 * record). Planning rows (proposals, revisions, reconciliation notes, requests) leave only through
 * the privacy officer's review of the export (ADR 0061); the applied outcome is the Movement's.
 * Revisions are immutable: the disposal path deletes them whole.
 */
import { and, asc, eq } from 'drizzle-orm';
import type { ErasureScope } from '../../../db/schema/columns';
import type { OperationContext } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import {
  compensationPayReviewRequest, compensationReviewLetter, compensationReviewParticipant, compensationReviewReconciliationItem, compensationReviewRevision,
} from './schema';

/** The Person's review rows and every revision of their proposals. */
export async function exportPlanning(ctx: OperationContext, personId: Id) {
  const of = ctx.organization.id;
  const rows = await ctx.tx.select({
    reviewId: compensationReviewParticipant.reviewId,
    relationshipId: compensationReviewParticipant.relationshipId,
    baseline: compensationReviewParticipant.baseline,
    components: compensationReviewParticipant.components,
    newAmount: compensationReviewParticipant.newAmount,
    newJobId: compensationReviewParticipant.newJobId,
    justification: compensationReviewParticipant.justification,
    flags: compensationReviewParticipant.flags,
    landing: compensationReviewParticipant.landing,
    movementId: compensationReviewParticipant.movementId,
  }).from(compensationReviewParticipant)
    .where(and(eq(compensationReviewParticipant.organizationId, of), eq(compensationReviewParticipant.personId, personId)))
    .orderBy(asc(compensationReviewParticipant.createdAt));
  const revisions = await ctx.tx.select({
    participantId: compensationReviewRevision.participantId,
    number: compensationReviewRevision.number,
    role: compensationReviewRevision.role,
    components: compensationReviewRevision.components,
    newAmount: compensationReviewRevision.newAmount,
    justification: compensationReviewRevision.justification,
    createdAt: compensationReviewRevision.createdAt,
  }).from(compensationReviewRevision)
    .where(and(eq(compensationReviewRevision.organizationId, of), eq(compensationReviewRevision.personId, personId)))
    .orderBy(asc(compensationReviewRevision.createdAt));
  const items = await ctx.tx.select({ reviewId: compensationReviewReconciliationItem.reviewId, kind: compensationReviewReconciliationItem.kind, resolution: compensationReviewReconciliationItem.resolution, note: compensationReviewReconciliationItem.note })
    .from(compensationReviewReconciliationItem)
    .where(and(eq(compensationReviewReconciliationItem.organizationId, of), eq(compensationReviewReconciliationItem.personId, personId)));
  return { rows, revisions, items };
}

/** Deletes the Person's review rows, revisions and reconciliation items with one Legal Entity. */
export async function erasePlanning(ctx: OperationContext, personId: Id, scope: ErasureScope): Promise<void> {
  const of = ctx.organization.id;
  await ctx.tx.delete(compensationReviewLetter).where(and(eq(compensationReviewLetter.organizationId, of), eq(compensationReviewLetter.personId, personId), eq(compensationReviewLetter.legalEntityId, scope.legalEntityId)));
  await ctx.tx.delete(compensationReviewRevision).where(and(eq(compensationReviewRevision.organizationId, of), eq(compensationReviewRevision.personId, personId), eq(compensationReviewRevision.legalEntityId, scope.legalEntityId)));
  await ctx.tx.delete(compensationReviewReconciliationItem).where(and(eq(compensationReviewReconciliationItem.organizationId, of), eq(compensationReviewReconciliationItem.personId, personId), eq(compensationReviewReconciliationItem.legalEntityId, scope.legalEntityId)));
  await ctx.tx.delete(compensationReviewParticipant).where(and(eq(compensationReviewParticipant.organizationId, of), eq(compensationReviewParticipant.personId, personId), eq(compensationReviewParticipant.legalEntityId, scope.legalEntityId)));
}

/** The Person's Compensation Letters. */
export async function exportLetters(ctx: OperationContext, personId: Id) {
  return ctx.tx.select({ reviewId: compensationReviewLetter.reviewId, html: compensationReviewLetter.html, documentId: compensationReviewLetter.documentId, deliveredAt: compensationReviewLetter.deliveredAt })
    .from(compensationReviewLetter)
    .where(and(eq(compensationReviewLetter.organizationId, ctx.organization.id), eq(compensationReviewLetter.personId, personId)))
    .orderBy(asc(compensationReviewLetter.createdAt));
}

/** Deletes the Person's letters with one Legal Entity (the delivered Document is the documents kernel's). */
export async function eraseLetters(ctx: OperationContext, personId: Id, scope: ErasureScope): Promise<void> {
  await ctx.tx.delete(compensationReviewLetter).where(and(eq(compensationReviewLetter.organizationId, ctx.organization.id), eq(compensationReviewLetter.personId, personId), eq(compensationReviewLetter.legalEntityId, scope.legalEntityId)));
}

/** The Pay-review Requests about the Person. */
export async function exportRequests(ctx: OperationContext, personId: Id) {
  return ctx.tx.select({
    relationshipId: compensationPayReviewRequest.relationshipId,
    reasonCode: compensationPayReviewRequest.reasonCode,
    justification: compensationPayReviewRequest.justification,
    desiredDate: compensationPayReviewRequest.desiredDate,
    state: compensationPayReviewRequest.state,
    decisionNote: compensationPayReviewRequest.decisionNote,
  }).from(compensationPayReviewRequest)
    .where(and(eq(compensationPayReviewRequest.organizationId, ctx.organization.id), eq(compensationPayReviewRequest.personId, personId)))
    .orderBy(asc(compensationPayReviewRequest.createdAt));
}

/** Deletes the Pay-review Requests about the Person with one Legal Entity. */
export async function eraseRequests(ctx: OperationContext, personId: Id, scope: ErasureScope): Promise<void> {
  await ctx.tx.delete(compensationPayReviewRequest).where(and(
    eq(compensationPayReviewRequest.organizationId, ctx.organization.id),
    eq(compensationPayReviewRequest.personId, personId),
    eq(compensationPayReviewRequest.legalEntityId, scope.legalEntityId),
  ));
}

/**
 * What the group holds about a Person, for an access request (export), and how it is disposed of
 * (erase, called only by the privacy module's disposal path, inside it, for one Legal Entity's
 * record). External Parties are not records about a Person of the area: they have no handlers.
 */
import { and, asc, eq } from 'drizzle-orm';
import type { ErasureScope } from '../../../../db/schema/columns';
import type { OperationContext } from '../../../../kernel/http';
import type { Id } from '../../../../kernel/ids';
import { peopleClassificationReview } from './schema';

/** Every Classification Review about the Person, with its answers, conclusion and dates (not who recorded it). */
export async function exportClassificationReviews(ctx: OperationContext, personId: Id) {
  const rows = await ctx.tx.select().from(peopleClassificationReview)
    .where(and(eq(peopleClassificationReview.organizationId, ctx.organization.id), eq(peopleClassificationReview.personId, personId)))
    .orderBy(asc(peopleClassificationReview.createdAt));
  return rows.map(row => ({
    id: row.id,
    relationshipId: row.relationshipId,
    state: row.state,
    questionSet: row.questionSet,
    answers: row.answers,
    conclusion: row.conclusion,
    outcome: row.outcome,
    reviewedOn: row.reviewedOn,
    nextReviewOn: row.nextReviewOn,
  }));
}

/** Deletes the Person's Classification Reviews under one Legal Entity (concluded ones too, on the disposal path). */
export async function eraseClassificationReviews(ctx: OperationContext, personId: Id, scope: ErasureScope): Promise<void> {
  await ctx.tx.delete(peopleClassificationReview).where(and(
    eq(peopleClassificationReview.organizationId, ctx.organization.id),
    eq(peopleClassificationReview.personId, personId),
    eq(peopleClassificationReview.legalEntityId, scope.legalEntityId),
  ));
}

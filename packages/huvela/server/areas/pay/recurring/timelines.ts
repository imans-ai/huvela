/**
 * The Timeline of a Recurring Pay Element's terms (ADR 0006, ADR 0051): one subject per element,
 * whose audit events are found by Person, relationship and Legal Entity through the element's own
 * row. A contractual element's rows have the Movement as origin; an operational line's rows have
 * none, so the origin is optional. Its audit events name the changed fields only.
 */
import { and, eq } from 'drizzle-orm';
import type { OperationContext } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import { type SubjectAnchors, defineTimeline } from '../../../kernel/timeline';
import { recurringElementKind } from './kinds';
import { payRecurringElement, payRecurringTerms } from './schema';

async function anchors(ctx: OperationContext, recurringId: Id): Promise<SubjectAnchors> {
  const [row] = await ctx.tx.select({ personId: payRecurringElement.personId, legalEntityId: payRecurringElement.legalEntityId, relationshipId: payRecurringElement.relationshipId })
    .from(payRecurringElement)
    .where(and(eq(payRecurringElement.organizationId, ctx.organization.id), eq(payRecurringElement.id, recurringId)))
    .limit(1);
  return row ? { personId: row.personId, legalEntityId: row.legalEntityId, employmentRelationshipId: row.relationshipId } : {};
}

/** Recurring terms. Audit actions `pay.recurring_terms.changed` and `.corrected`. */
export const recurringTermsTimeline = defineTimeline({
  name: 'pay.recurring_terms',
  table: payRecurringTerms,
  subject: recurringElementKind,
  anchors,
});

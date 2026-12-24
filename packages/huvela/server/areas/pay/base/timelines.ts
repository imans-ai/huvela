/**
 * The Timeline of the fact group `base_pay` (ADR 0006, ADR 0051): every row requires an origin (a
 * Movement or an Import Run), and its audit events are found by Person, relationship and Legal
 * Entity through the area's subject row. Its audit events name the changed fields only: the
 * amount is a `compensation` value and never enters an event.
 */
import { and, eq } from 'drizzle-orm';
import type { OperationContext } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import { type SubjectAnchors, defineTimeline } from '../../../kernel/timeline';
import { relationshipKind } from '../../people';
import { payBase, paySubject } from './schema';

async function anchors(ctx: OperationContext, relationshipId: Id): Promise<SubjectAnchors> {
  const [row] = await ctx.tx.select({ personId: paySubject.personId, legalEntityId: paySubject.legalEntityId })
    .from(paySubject)
    .where(and(eq(paySubject.organizationId, ctx.organization.id), eq(paySubject.relationshipId, relationshipId)))
    .limit(1);
  return { employmentRelationshipId: relationshipId, ...(row ? { personId: row.personId, legalEntityId: row.legalEntityId } : {}) };
}

/** Base pay. Audit actions `pay.base_pay.changed` and `.corrected`. */
export const basePayTimeline = defineTimeline({
  name: 'pay.base_pay',
  table: payBase,
  subject: relationshipKind,
  originRequired: true,
  anchors,
});

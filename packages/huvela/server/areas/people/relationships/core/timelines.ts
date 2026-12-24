/**
 * The group's two Timelines (ADR 0006, ADR 0015): the relationship status and the contract terms.
 * Both require an origin on every row (a Movement, or an Import Run), and their audit
 * events are found by Person, relationship and Legal Entity.
 */
import { and, eq } from 'drizzle-orm';
import type { OperationContext } from '../../../../kernel/http';
import type { Id } from '../../../../kernel/ids';
import { type SubjectAnchors, defineTimeline } from '../../../../kernel/timeline';
import { relationshipKind } from './kinds';
import { peopleContractTerms, peopleRelationship, peopleRelationshipStatus } from './schema';

async function anchors(ctx: OperationContext, relationshipId: Id): Promise<SubjectAnchors> {
  const [row] = await ctx.tx.select({ personId: peopleRelationship.personId, legalEntityId: peopleRelationship.legalEntityId })
    .from(peopleRelationship)
    .where(and(eq(peopleRelationship.organizationId, ctx.organization.id), eq(peopleRelationship.id, relationshipId)))
    .limit(1);
  return { employmentRelationshipId: relationshipId, ...(row ? { personId: row.personId, legalEntityId: row.legalEntityId } : {}) };
}

/** `active` from the start, `ended` from the day after the last day. Audit actions `people.relationship_status.changed` and `.corrected`. */
export const statusTimeline = defineTimeline({
  name: 'people.relationship_status',
  table: peopleRelationshipStatus,
  subject: relationshipKind,
  originRequired: true,
  anchors,
});

/** The contract terms. Audit actions `people.contract_terms.changed` and `.corrected`. */
export const contractTermsTimeline = defineTimeline({
  name: 'people.contract_terms',
  table: peopleContractTerms,
  subject: relationshipKind,
  originRequired: true,
  anchors,
});

/**
 * The upload guard this group registers with the `documents` kernel: every file stored as a
 * Document passes it, whoever uploads and through whichever route.
 *
 * - A type the pack serving the Legal Entity forbids is refused (`type_forbidden`).
 * - A type the pack allows only with a justification is refused unless an active requirement of the
 *   Organization asks for it with a recorded reason and names the relationship's Job
 *   (`justification_required`). A Document about a Person without a relationship is checked
 *   against each of the Person's relationships with that Legal Entity.
 * - Otherwise the Document takes the retention rule of its type's policy, unless the caller named
 *   one.
 */
import { and, eq } from 'drizzle-orm';
import type { DocumentAnchors, UploadGuard } from '../../../../kernel/documents';
import type { OperationContext } from '../../../../kernel/http';
import type { Id } from '../../../../kernel/ids';
import { getLegalEntity } from '../../../../kernel/structure';
import { peopleRelationship } from '../../relationships/core/schema';
import { namesJob } from './domain/rules';
import { refuse } from './errors';
import { relationshipFacts } from './facts';
import { requirementsToday } from './kinds';
import { policyOf, restrictionOf } from './policies';
import { effectiveRequirements } from './requirements';
import { requirementsPortFor } from './serving';

async function relationshipsOf(ctx: OperationContext, anchors: DocumentAnchors): Promise<Id[]> {
  if (anchors.relationshipId) return [anchors.relationshipId];
  if (!anchors.personId) return [];
  const rows = await ctx.tx.select({ id: peopleRelationship.id }).from(peopleRelationship)
    .where(and(
      eq(peopleRelationship.organizationId, ctx.organization.id),
      eq(peopleRelationship.personId, anchors.personId),
      eq(peopleRelationship.legalEntityId, anchors.legalEntityId),
    ));
  return rows.map(row => row.id);
}

export const uploadGuard: UploadGuard = {
  id: 'people.requirements',
  async check(ctx, { type, anchors }) {
    const today = requirementsToday(ctx);
    const entity = await getLegalEntity(ctx, { id: anchors.legalEntityId });
    const serving = requirementsPortFor(entity.country, today);
    const restriction = restrictionOf(serving.port, type);
    if (restriction === 'forbidden') throw refuse('domain_rule_violated', 'type_forbidden', ['type'], { pack: serving.pack });
    if (restriction === 'needs_justification') {
      const ids = await relationshipsOf(ctx, anchors);
      const facts = await relationshipFacts(ctx, { relationshipIds: ids, date: today });
      const { requirements } = await effectiveRequirements(ctx, entity.country, today);
      const justified = requirements.filter(requirement => requirement.source === 'organization' && requirement.type === type && requirement.justification !== null);
      const covered = [...facts.values()].some(item => justified.some(requirement => namesJob(requirement.predicates, item.jobId)));
      if (!covered) throw refuse('domain_rule_violated', 'justification_required', ['type']);
    }
    const policy = await policyOf(ctx, type, entity.country, today);
    return policy.source === 'fallback' ? null : { retentionRule: policy.retentionRule };
  },
};

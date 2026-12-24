/**
 * Processing Registry declarations of operation group `requirements/completeness` of the `people`
 * area. Spread into the area's `privacy.ts`. Completeness itself is computed at read time and never
 * stored.
 *
 * - `people.requirement_exemptions`: the exceptions HR records against completeness: which
 *   requirement a relationship is exempted from, for which purpose, why, until when it is followed
 *   up, and who decided and lifted it. Classes `employment` (the exception and its reasons) and
 *   `directory` (who decided). Kept with the personnel record (`labour.records`), as the record of
 *   why a relationship was confirmed with an exception. Not legal advice.
 *
 * The export handler returns the Person's exemptions without who decided them (another person's
 * data); the erase handler deletes those of one Legal Entity's relationships.
 */
import { and, asc, eq, inArray } from 'drizzle-orm';
import type { ErasureScope, ProcessingDeclaration } from '../../../../db/schema/columns';
import type { OperationContext } from '../../../../kernel/http';
import type { Id } from '../../../../kernel/ids';
import { peopleRelationship } from '../../relationships/core/schema';
import { peopleRequirementExemption } from './schema';

async function relationshipIds(ctx: OperationContext, personId: Id, legalEntityId?: Id): Promise<Id[]> {
  const rows = await ctx.tx.select({ id: peopleRelationship.id }).from(peopleRelationship)
    .where(and(
      eq(peopleRelationship.organizationId, ctx.organization.id),
      eq(peopleRelationship.personId, personId),
      ...(legalEntityId ? [eq(peopleRelationship.legalEntityId, legalEntityId)] : []),
    ));
  return rows.map(row => row.id);
}

async function exportExemptions(ctx: OperationContext, personId: Id) {
  const ids = await relationshipIds(ctx, personId);
  if (ids.length === 0) return [];
  const rows = await ctx.tx.select().from(peopleRequirementExemption)
    .where(and(eq(peopleRequirementExemption.organizationId, ctx.organization.id), inArray(peopleRequirementExemption.relationshipId, ids)))
    .orderBy(asc(peopleRequirementExemption.createdAt));
  return rows.map(row => ({
    relationshipId: row.relationshipId,
    requirementKey: row.requirementKey,
    purpose: row.purpose,
    reason: row.reason,
    followUpBy: row.followUpBy,
    decidedAt: row.createdAt,
    liftedAt: row.liftedAt,
    liftReason: row.liftReason,
  }));
}

async function eraseExemptions(ctx: OperationContext, personId: Id, scope: ErasureScope): Promise<void> {
  const ids = await relationshipIds(ctx, personId, scope.legalEntityId);
  if (ids.length === 0) return;
  await ctx.tx.delete(peopleRequirementExemption)
    .where(and(eq(peopleRequirementExemption.organizationId, ctx.organization.id), inArray(peopleRequirementExemption.relationshipId, ids)));
}

export const privacy = [
  {
    activity: 'people.requirement_exemptions',
    purposeKey: 'huvela.people.requirements_completeness.privacy.requirement_exemptions',
    dataClasses: ['employment', 'directory'],
    tables: [peopleRequirementExemption],
    legalBasis: 'legitimate_interest',
    retention: 'labour.records',
    export: exportExemptions,
    erase: eraseExemptions,
  },
] as const satisfies readonly ProcessingDeclaration<OperationContext>[];

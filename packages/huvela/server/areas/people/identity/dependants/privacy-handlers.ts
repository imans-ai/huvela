/**
 * What the group holds about a Person, for an access request (export), and how it is disposed of
 * (erase, called only by the privacy module's disposal path, inside it).
 *
 * A Dependant is a third party: the export returns what the Person declared about them (name, birth
 * date, relation, Designations) and never the Dependant's Identifier value, which is not the
 * Person's own data. Erasing a Legal Entity's record removes the Designations scoped to it, then
 * every Dependant left without any Designation.
 */
import { and, asc, eq, notExists, sql } from 'drizzle-orm';
import type { ErasureScope } from '../../../../db/schema/columns';
import type { OperationContext } from '../../../../kernel/http';
import type { Id } from '../../../../kernel/ids';
import { peopleDependant, peopleDependantDesignation } from './schema';

export async function exportDependants(ctx: OperationContext, personId: Id) {
  const dependants = await ctx.tx.select().from(peopleDependant)
    .where(and(eq(peopleDependant.organizationId, ctx.organization.id), eq(peopleDependant.personId, personId)))
    .orderBy(asc(peopleDependant.createdAt));
  const designations = await ctx.tx.select().from(peopleDependantDesignation)
    .where(and(eq(peopleDependantDesignation.organizationId, ctx.organization.id), eq(peopleDependantDesignation.personId, personId)))
    .orderBy(asc(peopleDependantDesignation.createdAt));
  return dependants.map(dependant => ({
    id: dependant.id,
    name: dependant.name,
    birthDate: dependant.birthDate,
    relation: dependant.relation,
    identifierScheme: dependant.identifierScheme,
    identifierHeld: dependant.identifierValue !== null,
    state: dependant.state,
    createdAt: dependant.createdAt,
    designations: designations.filter(item => item.dependantId === dependant.id).map(item => ({
      id: item.id,
      purpose: item.purpose,
      scope: item.scope,
      legalEntityId: item.legalEntityId,
      relationshipId: item.relationshipId,
      validFrom: item.validFrom,
      validTo: item.validTo,
      state: item.state,
      data: item.data,
      evidence: item.evidence,
    })),
  }));
}

export async function eraseDependants(ctx: OperationContext, personId: Id, scope: ErasureScope): Promise<void> {
  await ctx.tx.delete(peopleDependantDesignation).where(and(
    eq(peopleDependantDesignation.organizationId, ctx.organization.id),
    eq(peopleDependantDesignation.personId, personId),
    eq(peopleDependantDesignation.legalEntityId, scope.legalEntityId),
  ));
  await ctx.tx.delete(peopleDependant).where(and(
    eq(peopleDependant.organizationId, ctx.organization.id),
    eq(peopleDependant.personId, personId),
    notExists(ctx.tx.select({ one: sql`1` }).from(peopleDependantDesignation).where(and(
      eq(peopleDependantDesignation.organizationId, peopleDependant.organizationId),
      eq(peopleDependantDesignation.dependantId, peopleDependant.id),
    ))),
  ));
}

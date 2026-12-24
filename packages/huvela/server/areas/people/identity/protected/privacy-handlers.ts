/**
 * What the group holds about a Person, for an access request (export), and how it is disposed of
 * (erase, called only by the privacy module's disposal path, inside it).
 *
 * The export is the one path by which a Voluntary Self-identification leaves the person's own
 * screen: the privacy officer answering the person's data-subject request. Each record is exported
 * on its own, never joined to another. Statutory Declarations and Quota Eligibility are erased per
 * Legal Entity; the Voluntary Self-identification, about the Person and not one employer, whole.
 */
import { and, asc, eq } from 'drizzle-orm';
import type { ErasureScope } from '../../../../db/schema/columns';
import type { OperationContext } from '../../../../kernel/http';
import type { Id } from '../../../../kernel/ids';
import { peopleQuotaEligibility, peopleSelfIdentification, peopleStatutoryDeclaration } from './schema';

const without = (row: object, keys: readonly string[]) => Object.fromEntries(Object.entries(row).filter(([key]) => !keys.includes(key)));

export async function exportStatutoryDeclarations(ctx: OperationContext, personId: Id) {
  const rows = await ctx.tx.select().from(peopleStatutoryDeclaration)
    .where(and(eq(peopleStatutoryDeclaration.organizationId, ctx.organization.id), eq(peopleStatutoryDeclaration.personId, personId)))
    .orderBy(asc(peopleStatutoryDeclaration.createdAt));
  return rows.map(row => without(row, ['organizationId']));
}

export async function eraseStatutoryDeclarations(ctx: OperationContext, personId: Id, scope: ErasureScope): Promise<void> {
  await ctx.tx.delete(peopleStatutoryDeclaration).where(and(
    eq(peopleStatutoryDeclaration.organizationId, ctx.organization.id),
    eq(peopleStatutoryDeclaration.personId, personId),
    eq(peopleStatutoryDeclaration.legalEntityId, scope.legalEntityId),
  ));
}

export async function exportQuotaEligibility(ctx: OperationContext, personId: Id) {
  const rows = await ctx.tx.select().from(peopleQuotaEligibility)
    .where(and(eq(peopleQuotaEligibility.organizationId, ctx.organization.id), eq(peopleQuotaEligibility.personId, personId)))
    .orderBy(asc(peopleQuotaEligibility.createdAt));
  // The assessor is a third party: their identity and credentials stay out of the person's copy.
  return rows.map(row => without(row, ['organizationId', 'assessorName', 'assessorPersonId', 'assessorCouncil', 'assessorRegistration']));
}

export async function eraseQuotaEligibility(ctx: OperationContext, personId: Id, scope: ErasureScope): Promise<void> {
  await ctx.tx.delete(peopleQuotaEligibility).where(and(
    eq(peopleQuotaEligibility.organizationId, ctx.organization.id),
    eq(peopleQuotaEligibility.personId, personId),
    eq(peopleQuotaEligibility.legalEntityId, scope.legalEntityId),
  ));
}

export async function exportSelfIdentification(ctx: OperationContext, personId: Id) {
  const rows = await ctx.tx.select().from(peopleSelfIdentification)
    .where(and(eq(peopleSelfIdentification.organizationId, ctx.organization.id), eq(peopleSelfIdentification.personId, personId)))
    .orderBy(asc(peopleSelfIdentification.question));
  return rows.map(row => without(row, ['organizationId']));
}

export async function eraseSelfIdentification(ctx: OperationContext, personId: Id): Promise<void> {
  await ctx.tx.delete(peopleSelfIdentification)
    .where(and(eq(peopleSelfIdentification.organizationId, ctx.organization.id), eq(peopleSelfIdentification.personId, personId)));
}

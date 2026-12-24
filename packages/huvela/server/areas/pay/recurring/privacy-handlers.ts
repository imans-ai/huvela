/**
 * What the recurring pay records hold about a Person, for an access request (export), and how it is
 * disposed of (erase, called only by the privacy module's disposal path, for one Legal Entity's
 * record). One pair per table group: recurring lines with their terms, authorisations with
 * Payees, Opposition Records, accounts with destinations and requests, Tax Profiles and
 * declarations, Tax Allocation overrides. A Payee's account is a third party's data: the export
 * names the Payee and leaves its details out.
 */
import { and, asc, eq, inArray } from 'drizzle-orm';
import type { ErasureScope } from '../../../db/schema/columns';
import type { OperationContext } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import { payAccount, payAccountRequest, payDestination } from '../accounts/schema';
import { payAuthorisation, payOpposition, payPayee } from '../authorisations/schema';
import { payTaxAllocationOverride } from '../employer/schema';
import { payDeclaration, payTaxProfile } from '../tax/schema';
import { paySubject } from '../base/schema';
import { payRecurringElement, payRecurringTerms } from './schema';

async function relationshipIds(ctx: OperationContext, personId: Id, legalEntityId?: Id): Promise<Id[]> {
  const rows = await ctx.tx.select({ id: paySubject.relationshipId }).from(paySubject)
    .where(and(eq(paySubject.organizationId, ctx.organization.id), eq(paySubject.personId, personId), ...(legalEntityId ? [eq(paySubject.legalEntityId, legalEntityId)] : [])));
  return rows.map(row => row.id);
}

export async function exportRecurring(ctx: OperationContext, personId: Id) {
  const elements = await ctx.tx.select().from(payRecurringElement).where(and(eq(payRecurringElement.organizationId, ctx.organization.id), eq(payRecurringElement.personId, personId)));
  if (elements.length === 0) return [];
  const terms = await ctx.tx.select().from(payRecurringTerms)
    .where(and(eq(payRecurringTerms.organizationId, ctx.organization.id), inArray(payRecurringTerms.subjectId, elements.map(row => row.id))))
    .orderBy(asc(payRecurringTerms.recordedAt));
  return elements.map(element => ({
    relationshipId: element.relationshipId,
    elementId: element.elementId,
    origin: element.origin,
    decisionRef: element.decisionRef,
    terms: terms.filter(row => row.subjectId === element.id).map(row => ({
      validFrom: row.validFrom, validTo: row.validTo, active: row.active, calculation: row.calculation, amount: row.amount, rate: row.rate,
      quantity: row.quantity, unitValue: row.unitValue, parameter: row.parameter, kind: row.kind, reason: row.reason, recordedAt: row.recordedAt, supersededAt: row.supersededAt,
    })),
  }));
}

export async function eraseRecurring(ctx: OperationContext, personId: Id, scope: ErasureScope): Promise<void> {
  const of = ctx.organization.id;
  const elements = await ctx.tx.select({ id: payRecurringElement.id }).from(payRecurringElement)
    .where(and(eq(payRecurringElement.organizationId, of), eq(payRecurringElement.personId, personId), eq(payRecurringElement.legalEntityId, scope.legalEntityId)));
  if (elements.length === 0) return;
  const ids = elements.map(row => row.id);
  await ctx.tx.delete(payRecurringTerms).where(and(eq(payRecurringTerms.organizationId, of), inArray(payRecurringTerms.subjectId, ids)));
  await ctx.tx.delete(payRecurringElement).where(and(eq(payRecurringElement.organizationId, of), inArray(payRecurringElement.id, ids)));
}

export async function exportAuthorisations(ctx: OperationContext, personId: Id) {
  const rows = await ctx.tx.select().from(payAuthorisation).where(and(eq(payAuthorisation.organizationId, ctx.organization.id), eq(payAuthorisation.personId, personId)));
  const payees = rows.length === 0
    ? []
    : await ctx.tx.select({ authorisationId: payPayee.authorisationId, name: payPayee.name }).from(payPayee).where(and(eq(payPayee.organizationId, ctx.organization.id), inArray(payPayee.authorisationId, rows.map(row => row.id))));
  return rows.map(row => ({
    relationshipId: row.relationshipId, basis: row.basis, state: row.state, validFrom: row.validFrom, validUntil: row.validUntil, endedOn: row.endedOn,
    limitKind: row.limitKind, limitAmount: row.limitAmount, limitRate: row.limitRate, reference: row.reference, note: row.note, endReason: row.endReason,
    payee: payees.find(payee => payee.authorisationId === row.id)?.name ?? null,
  }));
}

export async function eraseAuthorisations(ctx: OperationContext, personId: Id, scope: ErasureScope): Promise<void> {
  const of = ctx.organization.id;
  const rows = await ctx.tx.select({ id: payAuthorisation.id }).from(payAuthorisation)
    .where(and(eq(payAuthorisation.organizationId, of), eq(payAuthorisation.personId, personId), eq(payAuthorisation.legalEntityId, scope.legalEntityId)));
  if (rows.length === 0) return;
  const ids = rows.map(row => row.id);
  await ctx.tx.update(payRecurringElement).set({ authorisationId: null }).where(and(eq(payRecurringElement.organizationId, of), inArray(payRecurringElement.authorisationId, ids)));
  await ctx.tx.delete(payPayee).where(and(eq(payPayee.organizationId, of), inArray(payPayee.authorisationId, ids)));
  await ctx.tx.delete(payAuthorisation).where(and(eq(payAuthorisation.organizationId, of), inArray(payAuthorisation.id, ids)));
}

export async function exportOppositions(ctx: OperationContext, personId: Id) {
  return ctx.tx.select({
    relationshipId: payOpposition.relationshipId, agreementId: payOpposition.agreementId, clauseVersionId: payOpposition.clauseVersionId, kind: payOpposition.kind,
    receivedOn: payOpposition.receivedOn, channel: payOpposition.channel, note: payOpposition.note, createdAt: payOpposition.createdAt,
  }).from(payOpposition).where(and(eq(payOpposition.organizationId, ctx.organization.id), eq(payOpposition.personId, personId))).orderBy(asc(payOpposition.createdAt));
}

export async function eraseOppositions(ctx: OperationContext, personId: Id, scope: ErasureScope): Promise<void> {
  await ctx.tx.delete(payOpposition).where(and(eq(payOpposition.organizationId, ctx.organization.id), eq(payOpposition.personId, personId), eq(payOpposition.legalEntityId, scope.legalEntityId)));
}

export async function exportAccounts(ctx: OperationContext, personId: Id) {
  const of = ctx.organization.id;
  const accounts = await ctx.tx.select().from(payAccount).where(and(eq(payAccount.organizationId, of), eq(payAccount.personId, personId)));
  const requests = await ctx.tx.select().from(payAccountRequest).where(and(eq(payAccountRequest.organizationId, of), eq(payAccountRequest.personId, personId)));
  const ids = await relationshipIds(ctx, personId);
  const destinations = ids.length === 0 ? [] : await ctx.tx.select().from(payDestination).where(and(eq(payDestination.organizationId, of), inArray(payDestination.subjectId, ids)));
  return {
    accounts: accounts.map(row => ({ id: row.id, scheme: row.scheme, details: row.details, verification: row.verification, createdAt: row.createdAt })),
    destinations: destinations.map(row => ({ relationshipId: row.subjectId, accountId: row.accountId, validFrom: row.validFrom, validTo: row.validTo, supersededAt: row.supersededAt })),
    requests: requests.map(row => ({ relationshipId: row.relationshipId, accountId: row.accountId, state: row.state, effectiveFrom: row.effectiveFrom, onBehalf: row.onBehalf, createdAt: row.createdAt, decidedAt: row.decidedAt })),
  };
}

export async function eraseAccounts(ctx: OperationContext, personId: Id, scope: ErasureScope): Promise<void> {
  const of = ctx.organization.id;
  const ids = await relationshipIds(ctx, personId, scope.legalEntityId);
  if (ids.length > 0) await ctx.tx.delete(payDestination).where(and(eq(payDestination.organizationId, of), inArray(payDestination.subjectId, ids)));
  await ctx.tx.delete(payAccountRequest).where(and(eq(payAccountRequest.organizationId, of), eq(payAccountRequest.personId, personId), eq(payAccountRequest.legalEntityId, scope.legalEntityId)));
  await ctx.tx.delete(payAccount).where(and(eq(payAccount.organizationId, of), eq(payAccount.personId, personId), eq(payAccount.legalEntityId, scope.legalEntityId)));
}

export async function exportTax(ctx: OperationContext, personId: Id) {
  const of = ctx.organization.id;
  const ids = await relationshipIds(ctx, personId);
  const profiles = ids.length === 0 ? [] : await ctx.tx.select().from(payTaxProfile).where(and(eq(payTaxProfile.organizationId, of), inArray(payTaxProfile.subjectId, ids)));
  const declared = await ctx.tx.select().from(payDeclaration).where(and(eq(payDeclaration.organizationId, of), eq(payDeclaration.personId, personId)));
  const overrides = ids.length === 0 ? [] : await ctx.tx.select().from(payTaxAllocationOverride).where(and(eq(payTaxAllocationOverride.organizationId, of), inArray(payTaxAllocationOverride.subjectId, ids)));
  return {
    taxProfiles: profiles.map(row => ({ relationshipId: row.subjectId, validFrom: row.validFrom, validTo: row.validTo, packData: row.packData, supersededAt: row.supersededAt })),
    declarations: declared.map(row => ({ relationshipId: row.relationshipId, kind: row.kind, periodStart: row.periodStart, packData: row.packData, declaredOn: row.declaredOn })),
    taxAllocations: overrides.map(row => ({ relationshipId: row.subjectId, allocationId: row.allocationId, validFrom: row.validFrom, validTo: row.validTo })),
  };
}

export async function eraseTax(ctx: OperationContext, personId: Id, scope: ErasureScope): Promise<void> {
  const of = ctx.organization.id;
  const ids = await relationshipIds(ctx, personId, scope.legalEntityId);
  if (ids.length > 0) {
    await ctx.tx.delete(payTaxProfile).where(and(eq(payTaxProfile.organizationId, of), inArray(payTaxProfile.subjectId, ids)));
    await ctx.tx.delete(payTaxAllocationOverride).where(and(eq(payTaxAllocationOverride.organizationId, of), inArray(payTaxAllocationOverride.subjectId, ids)));
  }
  await ctx.tx.delete(payDeclaration).where(and(eq(payDeclaration.organizationId, of), eq(payDeclaration.personId, personId), eq(payDeclaration.legalEntityId, scope.legalEntityId)));
}

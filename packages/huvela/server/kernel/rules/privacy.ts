/**
 * The personal data the `rules` kernel module holds, as Processing Registry declarations. Read by
 * the composition root.
 *
 * - A Company Policy is the employer's rule, not anyone's personal data; its Timeline names the
 *   Host User who recorded each version (`recorded_by`), kept for accountability while the policy
 *   and the calculations that pinned it must be explained. No export or erase handler by Person
 *   id: the recorder is a Host User, and the audit module already exports what a Person did.
 * - Collective Agreements, their scope and clauses are the employer's and the unions' instruments:
 *   organisations' names, no personal data.
 * - An Applicability Decision about one relationship says which union's instrument covers a person;
 *   its evidence may record union representation or a differentiated category, so it is of the
 *   protected class (union membership and opposition are sensitive data). Kept with the labour
 *   records.
 * - An Individual Agreement is a term of one person's contract, of the employment class.
 * Both Timelines also name the Host User who recorded each row (`recorded_by`, directory class).
 */
import { and, eq } from 'drizzle-orm';
import type { ErasureScope, ProcessingDeclaration } from '../../db/schema/columns';
import type { OperationContext } from '../http';
import type { Id } from '../ids';
import { applicabilityDecision, companyPolicy, companyPolicyVersion, individualAgreement } from './schema';

async function exportDecisions(ctx: OperationContext, personId: Id): Promise<unknown> {
  const rows = await ctx.tx.select().from(applicabilityDecision)
    .where(and(eq(applicabilityDecision.organizationId, ctx.organization.id), eq(applicabilityDecision.personId, personId)));
  return { applicabilityDecisions: rows };
}

async function eraseDecisions(ctx: OperationContext, personId: Id, scope: ErasureScope): Promise<void> {
  await ctx.tx.delete(applicabilityDecision).where(and(
    eq(applicabilityDecision.organizationId, ctx.organization.id),
    eq(applicabilityDecision.personId, personId),
    eq(applicabilityDecision.legalEntityId, scope.legalEntityId),
  ));
}

async function exportIndividual(ctx: OperationContext, personId: Id): Promise<unknown> {
  const rows = await ctx.tx.select().from(individualAgreement)
    .where(and(eq(individualAgreement.organizationId, ctx.organization.id), eq(individualAgreement.personId, personId)));
  return { individualAgreements: rows };
}

async function eraseIndividual(ctx: OperationContext, personId: Id, scope: ErasureScope): Promise<void> {
  await ctx.tx.delete(individualAgreement).where(and(
    eq(individualAgreement.organizationId, ctx.organization.id),
    eq(individualAgreement.personId, personId),
    eq(individualAgreement.legalEntityId, scope.legalEntityId),
  ));
}

export const privacy = [
  {
    activity: 'rules.company_policy',
    purposeKey: 'huvela.rules.privacy.company_policy',
    dataClasses: ['directory'],
    tables: [companyPolicy, companyPolicyVersion],
    legalBasis: 'legitimate_interest',
    retention: 'rules.company_policy',
  },
  {
    activity: 'rules.applicability_decision',
    purposeKey: 'huvela.agreements.privacy.applicability',
    dataClasses: ['directory', 'employment', 'protected'],
    tables: [applicabilityDecision],
    legalBasis: 'legal_obligation',
    retention: 'labour.records',
    export: exportDecisions,
    erase: eraseDecisions,
  },
  {
    activity: 'rules.individual_agreement',
    purposeKey: 'huvela.agreements.privacy.individual',
    dataClasses: ['directory', 'employment'],
    tables: [individualAgreement],
    legalBasis: 'contract',
    retention: 'labour.records',
    export: exportIndividual,
    erase: eraseIndividual,
  },
] as const satisfies readonly ProcessingDeclaration<OperationContext>[];

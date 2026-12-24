/**
 * Processing Registry declarations of operation group `filings` of the `obligations` area. Spread
 * into the area's `privacy.ts`.
 *
 * - `obligations.filings`: Filing Requirements and their immutable revisions (Fact Notices carry
 *   contract, identity and pay facts: `employment`, `personal_identity`, `compensation`), filing
 *   packages and dispatches (`directory` for who approved and recorded). Default basis: a legal
 *   obligation. Kept with the labour records; Evidence, no erase handler (see `DRAFT-NOTES.md`).
 */
import { and, eq, inArray } from 'drizzle-orm';
import type { ProcessingDeclaration } from '../../../db/schema/columns';
import type { OperationContext } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import { obligationsObligation } from '../register/schema';
import { obligationsFilingDispatch, obligationsFilingPackage, obligationsFilingRequirement, obligationsFilingRevision } from './schema';

async function exportFilings(ctx: OperationContext, personId: Id) {
  const obligations = await ctx.tx.select({ id: obligationsObligation.id }).from(obligationsObligation)
    .where(and(eq(obligationsObligation.organizationId, ctx.organization.id), eq(obligationsObligation.personId, personId)));
  if (obligations.length === 0) return { requirements: [], revisions: [] };
  const requirements = await ctx.tx.select().from(obligationsFilingRequirement)
    .where(and(eq(obligationsFilingRequirement.organizationId, ctx.organization.id), inArray(obligationsFilingRequirement.obligationId, obligations.map(row => row.id))));
  const revisions = requirements.length === 0
    ? []
    : await ctx.tx.select().from(obligationsFilingRevision)
        .where(and(eq(obligationsFilingRevision.organizationId, ctx.organization.id), inArray(obligationsFilingRevision.requirementId, requirements.map(row => row.id))));
  return { requirements, revisions };
}

export const privacy = [
  {
    activity: 'obligations.filings',
    purposeKey: 'huvela.obligations.privacy.filings',
    dataClasses: ['employment', 'personal_identity', 'compensation', 'directory', 'health_clinical'],
    tables: [obligationsFilingRequirement, obligationsFilingRevision, obligationsFilingPackage, obligationsFilingDispatch],
    legalBasis: 'legal_obligation',
    retention: 'obligations.records',
    export: (ctx: OperationContext, personId: Id) => exportFilings(ctx, personId),
  },
] as const satisfies readonly ProcessingDeclaration<OperationContext>[];

/**
 * Processing Registry declarations of operation group `register` of the `obligations` area. Spread
 * into the area's `privacy.ts`.
 *
 * - `obligations.register`: Obligations about a person and their attempts; Data Class `employment`
 *   (the fact an obligation reveals: an admission, a termination, on its date) and `directory` (who
 *   recorded an attempt). Default basis: a legal obligation. Kept under the `obligations.records`
 *   rule of the packs. The export handler returns a Person's obligations with their attempts; there
 *   is no erase handler: they are evidence that the employer met its obligations, and an activity
 *   without one is never proposed for disposal.
 */
import { and, eq, inArray } from 'drizzle-orm';
import type { ProcessingDeclaration } from '../../../db/schema/columns';
import type { OperationContext } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import { obligationsAttempt, obligationsObligation } from './schema';

async function exportObligations(ctx: OperationContext, personId: Id) {
  const obligations = await ctx.tx.select().from(obligationsObligation)
    .where(and(eq(obligationsObligation.organizationId, ctx.organization.id), eq(obligationsObligation.personId, personId)));
  const ids = obligations.map(row => row.id);
  const attempts = ids.length === 0
    ? []
    : await ctx.tx.select().from(obligationsAttempt)
        .where(and(eq(obligationsAttempt.organizationId, ctx.organization.id), inArray(obligationsAttempt.obligationId, ids)));
  return { obligations, attempts };
}

export const privacy = [
  {
    activity: 'obligations.register',
    purposeKey: 'huvela.obligations.register.privacy.register',
    dataClasses: ['employment', 'directory'],
    tables: [obligationsObligation, obligationsAttempt],
    legalBasis: 'legal_obligation',
    retention: 'obligations.records',
    export: (ctx: OperationContext, personId: Id) => exportObligations(ctx, personId),
  },
] as const satisfies readonly ProcessingDeclaration<OperationContext>[];

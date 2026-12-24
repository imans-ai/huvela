import { and, eq, inArray, isNull, or } from 'drizzle-orm';
import type { OperationContext } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import { Money } from '../../../kernel/quantities';
import { payrollPackage } from '../handoff/schema';
import { setContent } from '../inputs/collect';
import { payrollRun } from '../runs/schema';
import { payrollPaymentEvidence } from '../statements/schema';
import { payrollResultLine, payrollResultVersion } from './schema';

/** Owner-to-owner evidence read. The caller must authorize the relationship; no amounts are returned. */
export async function paidDeductionSets(ctx: OperationContext, input: {
  readonly relationshipId: Id;
  readonly legalEntityId: Id;
  readonly source: string;
  readonly factType: string;
  readonly sourceRef: Id;
  readonly setIds: readonly Id[];
}): Promise<ReadonlySet<Id>> {
  const verified = new Set<Id>();
  if (input.setIds.length === 0) return verified;
  const p = payrollPackage;
  const r = payrollResultVersion;
  const run = payrollRun;
  const payment = payrollPaymentEvidence;
  const batches = await ctx.tx.selectDistinct({ setId: p.inputSetId, resultId: r.id }).from(p)
    .innerJoin(run, and(eq(run.organizationId, p.organizationId), eq(run.id, p.runId), eq(run.revision, p.revision)))
    .innerJoin(r, and(eq(r.organizationId, p.organizationId), eq(r.packageId, p.id), eq(r.runId, p.runId)))
    .innerJoin(payment, and(eq(payment.organizationId, run.organizationId), eq(payment.runId, run.id),
      or(eq(payment.relationshipId, input.relationshipId), and(isNull(payment.relationshipId), eq(run.payment, 'confirmed')))))
    .where(and(eq(p.organizationId, ctx.organization.id), eq(run.legalEntityId, input.legalEntityId), eq(run.state, 'closed'),
      eq(r.state, 'accepted'), eq(r.level, 2), inArray(p.inputSetId, input.setIds)));
  for (const batch of batches) {
    const { facts, lines } = await setContent(ctx, batch.setId);
    const matching = facts.filter(fact => fact.relationshipId === input.relationshipId && fact.source === input.source
      && fact.factType === input.factType && fact.sourceRef === input.sourceRef);
    const sent = lines.find(line => matching.length === 1 && line.factId === matching[0]?.id);
    if (!sent?.valueAmount || !sent.valueCurrency || sent.originPeriod || !sent.derivation.authorisationId) continue;
    // Results do not retain the individual matching key. Only unambiguous one-to-one deductions
    // may corroborate a snapshot; multiple segments or an adjustment stay in specialist review.
    if (lines.filter(line => line.relationshipId === input.relationshipId && line.elementId === sent.elementId).length !== 1) continue;
    const line = payrollResultLine;
    const returned = await ctx.tx.select({ values: line.restricted }).from(line)
      .where(and(eq(line.organizationId, ctx.organization.id), eq(line.resultVersionId, batch.resultId),
        eq(line.relationshipId, input.relationshipId), eq(line.elementId, sent.elementId), eq(line.elementClass, 'deduction')));
    const value = returned.length === 1 ? returned[0]?.values : null;
    if (!value?.amount || value.currency !== sent.valueCurrency) continue;
    const amount = Money.parse(sent.valueAmount, sent.valueCurrency);
    if (amount.compare(Money.zero(sent.valueCurrency)) > 0 && amount.compare(Money.parse(value.amount, value.currency)) === 0) verified.add(batch.setId);
  }
  return verified;
}

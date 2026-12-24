import { and, eq, gte, inArray, lte, max, min, ne } from 'drizzle-orm';
import { HuvelaError } from '../../../kernel/errors';
import type { OperationContext } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import { LocalDate } from '../../../kernel/time';
import { payrollRun as run } from '../runs/schema';
import { payrollResultLine as line, payrollResultVersion as result } from './schema';

export const payrollCostCapability = 'huvela.payroll.view';

function requirePermission(ctx: OperationContext): void {
  if (!ctx.can(payrollCostCapability)) throw new HuvelaError('no_permission', { params: { permission: payrollCostCapability } });
}

/** For the analytics engine only: relationshipIds must come from its authorised Population Spine. */
export async function payrollCostFacts(ctx: OperationContext, input: {
  relationshipIds: readonly Id[];
  legalEntityId?: Id;
  period: { from: LocalDate; to: LocalDate };
}) {
  requirePermission(ctx);
  if (input.relationshipIds.length === 0) return [];
  const rows = await ctx.tx.select({ relationship: line.relationshipId, from: run.periodFrom, to: run.periodTo,
    component: line.elementClass, amount: line.financial })
    .from(line)
    .innerJoin(result, and(eq(result.organizationId, line.organizationId), eq(result.id, line.resultVersionId)))
    .innerJoin(run, and(eq(run.organizationId, result.organizationId), eq(run.id, result.runId)))
    .where(and(eq(line.organizationId, ctx.organization.id), eq(result.state, 'accepted'),
      eq(result.level, 2), ne(run.state, 'cancelled'), inArray(line.relationshipId, input.relationshipIds),
      input.legalEntityId ? eq(run.legalEntityId, input.legalEntityId) : undefined,
      lte(run.periodFrom, input.period.to), gte(run.periodTo, input.period.from),
      // Advances can also appear in the regular run. Do not add advance runs to employer cost.
      ne(run.runKind, 'advance'), inArray(line.elementClass, ['earning', 'employer_charge'])));

  return rows.flatMap(({ relationship, from, to, component, amount }) =>
    amount?.amount != null && amount.currency !== null ? [{ relationship, from, to, component, amount: amount.amount, currency: amount.currency }] : []);
}

/** A later closed run does not make earlier unfinished runs final. */
export async function payrollCostClosedThrough(ctx: OperationContext, legalEntityId?: Id): Promise<LocalDate | null> {
  requirePermission(ctx);
  const where = and(eq(run.organizationId, ctx.organization.id), ne(run.runKind, 'advance'),
    legalEntityId ? eq(run.legalEntityId, legalEntityId) : undefined);
  const [closed] = await ctx.tx.select({ to: max(run.periodTo) }).from(run).where(and(where, eq(run.state, 'closed')));
  const [open] = await ctx.tx.select({ from: min(run.periodFrom) }).from(run)
    .where(and(where, ne(run.state, 'closed'), ne(run.state, 'cancelled')));
  if (!closed?.to) return null;
  return open?.from ? LocalDate.min(closed.to, LocalDate.addDays(open.from, -1)) : closed.to;
}

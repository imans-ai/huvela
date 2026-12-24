import { and, eq, ne } from 'drizzle-orm';
import { accessContext } from '../../../kernel/access';
import { openCase } from '../../../kernel/approvals';
import { recordAuditEvent } from '../../../kernel/audit';
import { defineCommand } from '../../../kernel/http';
import { type Id, newId } from '../../../kernel/ids';
import { people } from '../../../kernel/people-port';
import { Money, currency } from '../../../kernel/quantities';
import type { LocalDate } from '../../../kernel/time';
import { SPOT_APPROVAL } from './approvals';
import { roundAward } from './domain/calculation';
import { award, spotBudget } from './schema';
import { MANAGE, NOMINATE, auditAward, awardKind, budgetKind, covered, employment, fail, nonnegative, required, rulesOf } from './store';

export const saveSpotBudget = defineCommand('compensation.saveSpotBudget', async (ctx, input: { unitId: Id; legalEntityId: Id; year: number; currency: string; amount: string }) => {
  await covered(ctx, MANAGE, { personId: null, legalEntityId: input.legalEntityId, unitId: input.unitId });
  if (!Number.isSafeInteger(input.year) || input.year < 1900 || input.year > 9999) fail('invalid_period', 'invalid_input');
  const code = currency(input.currency).code;
  const amount = roundAward(nonnegative(input.amount, code)).toDecimalString();
  const [current] = await ctx.tx.select().from(spotBudget).where(and(eq(spotBudget.organizationId, ctx.organization.id), eq(spotBudget.legalEntityId, input.legalEntityId), eq(spotBudget.unitId, input.unitId), eq(spotBudget.year, input.year), eq(spotBudget.currency, code))).for('update');
  if (current) ctx.expectVersion(current.version);
  const [row] = current
    ? await ctx.tx.update(spotBudget).set({ amount, version: current.version + 1 }).where(and(eq(spotBudget.organizationId, ctx.organization.id), eq(spotBudget.id, current.id))).returning()
    : await ctx.tx.insert(spotBudget).values({ unitId: input.unitId, legalEntityId: input.legalEntityId, year: input.year, amount, currency: code, organizationId: ctx.organization.id }).returning();
  await recordAuditEvent(ctx, { action: 'compensation.spot_budget.saved', subject: { kind: budgetKind, id: row!.id, legalEntityId: input.legalEntityId }, changes: [{ table: spotBudget, id: row!.id, fields: [spotBudget.amount] }] });
  return row!;
});

export const nominateSpot = defineCommand('compensation.nominateSpotAward', async (ctx, input: { budgetId: Id; relationshipId: Id; nominatorRelationshipId: Id; amount: string; reason: string; payment: LocalDate; payElementClass: string }) => {
  const [budget] = await ctx.tx.select().from(spotBudget).where(and(eq(spotBudget.organizationId, ctx.organization.id), eq(spotBudget.id, input.budgetId))).for('update');
  if (!budget) fail('not_found', 'not_found');
  const subject = await employment(ctx, input.relationshipId, budget.legalEntityId);
  const actor = await accessContext(ctx);
  if (!actor.relationshipIds.includes(input.nominatorRelationshipId)) fail('invalid_nominator');
  const manager = await people(ctx).managerOf(ctx, { relationshipId: subject.relationshipId, on: input.payment });
  if (manager.relationshipId !== input.nominatorRelationshipId || actor.personId === subject.personId) fail('invalid_nominator');
  const placement = (await people(ctx).relationshipFacts(ctx, { on: input.payment, relationshipIds: [subject.relationshipId] }))[0];
  if (placement?.unitId !== budget.unitId || Number(input.payment.slice(0, 4)) !== budget.year) fail('invalid_spot_budget');
  await covered(ctx, NOMINATE, { ...subject, unitId: budget.unitId }, false);
  const amount = roundAward(nonnegative(input.amount, budget.currency));
  if (!amount.isPositive()) fail('invalid_amount', 'invalid_input');
  const rows = await ctx.tx.select({ amount: award.amount }).from(award).where(and(eq(award.organizationId, ctx.organization.id), eq(award.spotBudgetId, budget.id), ne(award.decision, 'cancelled')));
  const total = Money.sum(rows.map(row => Money.parse(row.amount ?? '0', budget.currency)), budget.currency).plus(amount);
  const id = newId();
  const opened = await openCase(ctx, { requestType: SPOT_APPROVAL, subject: { ...subject, kind: awardKind, id }, revision: id, facts: { nominator: input.nominatorRelationshipId, budget_exceeded: total.compare(Money.parse(budget.amount, budget.currency)) > 0 }, excludedPersons: [subject.personId] });
  if (opened.status === 'not_coverable') fail('approval_not_coverable');
  const { rules } = await rulesOf(ctx, subject.legalEntityId, input.payment);
  const [row] = await ctx.tx.insert(award).values({
    id, organizationId: ctx.organization.id, approvalCaseId: opened.caseId, spotBudgetId: budget.id,
    legalEntityId: subject.legalEntityId, relationshipId: subject.relationshipId, personId: subject.personId,
    amount: amount.toDecimalString(), currency: budget.currency, reason: required(input.reason), missing: [], nature: rules.defaultNature('spot_award'),
    payment: input.payment, periodFrom: input.payment, periodTo: input.payment, payElementClass: required(input.payElementClass),
  }).returning();
  await auditAward(ctx, 'nominated', row!);
  return row!;
});

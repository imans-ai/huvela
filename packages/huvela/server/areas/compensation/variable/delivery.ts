import { and, eq, ne, sql } from 'drizzle-orm';
import { recordAuditEvent } from '../../../kernel/audit';
import { type OperationContext, defineCommand } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import { publish } from '../../../kernel/outbox';
import { Money } from '../../../kernel/quantities';
import type { LocalDate } from '../../../kernel/time';
import { roundAward } from './domain/calculation';
import { type AwardInstruction, type Settlement, awardDeliveryChanged, payInputs } from './ports';
import { award, awardRun, paymentHistory, recovery } from './schema';
import { type AwardRow, DELIVER, EXPORT, auditAward, awardKind, awardOf, covered, employment, fail, nonnegative, required, rowsOf, rulesOf, runOf, updateAward, updateRun } from './store';

const keyOf = (row: AwardRow) => `${row.id}:${row.revision}`;

export async function reviewPayment(ctx: OperationContext, row: AwardRow, on = row.payment): Promise<string | undefined> {
  if (row.nature !== 'profit_sharing' || !row.amount || Money.parse(row.amount, row.currency).isZero()) return undefined;
  // All plans of this entity share the same ledger; serialize checks, including external history.
  await lockLedger(ctx, row.legalEntityId);
  const scope = and(eq(award.organizationId, ctx.organization.id), eq(award.personId, row.personId), eq(award.legalEntityId, row.legalEntityId));
  const other = await ctx.tx.select().from(award).where(and(scope, ne(award.id, row.id), eq(award.nature, 'profit_sharing')));
  const historical = await ctx.tx.select().from(paymentHistory).where(and(eq(paymentHistory.organizationId, ctx.organization.id), eq(paymentHistory.personId, row.personId), eq(paymentHistory.legalEntityId, row.legalEntityId)));
  const otherPayments = [...historical.map(entry => entry.paidOn), ...other.flatMap((entry) => {
    if (entry.paidOn) return [entry.paidOn];
    if (entry.decision !== 'approved' || entry.delivery === 'withdrawn' || entry.delivery === 'rejected' || !entry.amount || Money.parse(entry.amount, entry.currency).isZero()) return [];
    return [entry.payment];
  })];
  const { rules } = await rulesOf(ctx, row.legalEntityId, on);
  return rules.reviewAwardRun({ nature: row.nature, payment: on, otherPayments }).errors[0];
}

async function lockLedger(ctx: OperationContext, legalEntityId: Id): Promise<void> {
  await ctx.tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${`compensation.variable:${ctx.organization.id}:${legalEntityId}`}, 0))`);
}

function instruction(row: AwardRow): AwardInstruction {
  if (row.amount === null) fail('unresolved_awards');
  return {
    key: keyOf(row), relationshipId: row.relationshipId, payElementClass: row.payElementClass, nature: row.nature,
    amount: Money.parse(row.amount, row.currency).toDecimalString().replace(/(\.\d*?[1-9])0+$/, '$1').replace(/\.0+$/, ''),
    currency: row.currency, earningPeriod: { from: row.periodFrom, to: row.periodTo }, intendedPaymentDate: row.payment, sourceRef: row.id,
  };
}

export const deliver = defineCommand('compensation.deliverAwards', async (ctx, input: ({ runId: Id } | { awardId: Id }) & { channel: 'payroll' | 'export' }) => {
  const initial = 'awardId' in input ? await awardOf(ctx, input.awardId) : null;
  const runId = 'runId' in input ? input.runId : initial?.runId ?? null;
  const run = runId ? await runOf(ctx, runId, true) : null;
  if (run && !['approved', 'delivering', 'closed'].includes(run.state)) fail('invalid_state');
  const rows = initial ? [await awardOf(ctx, initial.id, true)] : run ? await rowsOf(ctx, run.id, true) : [];
  const payroll = payInputs();
  if (input.channel === 'payroll' && payroll.status === 'unsupported') fail('payroll_unsupported', 'unsupported');
  const file: AwardInstruction[] = [];
  const saved: AwardRow[] = [];
  for (const row of rows) {
    await covered(ctx, DELIVER, row);
    if (input.channel === 'export') await covered(ctx, EXPORT, row);
    if (row.decision !== 'approved' || row.settlement === 'paid' || row.settlement === 'reversed' || row.delivery === 'withdrawn' || row.delivery === 'accepted') continue;
    if (row.delivery === 'exported') {
      if (input.channel === 'export') file.push(instruction(row));
      continue;
    }
    const warning = await reviewPayment(ctx, row);
    let next: AwardRow;
    const item = instruction(row);
    if (warning) next = await updateAward(ctx, row, { delivery: 'rejected', deliveryReason: warning });
    else if (input.channel === 'export') {
      file.push(item);
      next = await updateAward(ctx, row, { delivery: 'exported', deliveryReason: null });
    }
    else if (payroll.status === 'supported') {
      const answer = (await payroll.port.submit(ctx, [item])).get(item.key);
      next = await updateAward(ctx, row, { delivery: answer?.status ?? 'submitted', deliveryReason: answer?.status === 'rejected' ? answer.reason : null });
    }
    else fail('payroll_unsupported', 'unsupported');
    saved.push(next);
    await auditAward(ctx, 'delivery_changed', next);
    await publish(ctx, awardDeliveryChanged, { subject: { kind: awardKind, id: next.id }, data: { awardId: next.id } });
  }
  if (run && saved.length) {
    const current = await rowsOf(ctx, run.id);
    const state = current.every(row => row.decision === 'cancelled' || ['accepted', 'exported', 'withdrawn'].includes(row.delivery)) ? 'closed' : 'delivering';
    const next = await updateRun(ctx, run, { state });
    await recordAuditEvent(ctx, { action: 'compensation.award_run.delivery_checked', subject: { kind: awardKind, id: saved[0]!.id }, changes: [{ table: awardRun, id: next.id, fields: [awardRun.state] }] });
  }
  if (!saved.length) {
    const row = rows[0];
    if (!row) fail('not_found', 'not_found');
    await auditAward(ctx, 'delivery_checked', row);
  }
  return { results: saved.map(row => ({ id: row.id, delivery: row.delivery, reason: row.deliveryReason })), export: file };
});

export const withdrawAward = defineCommand('compensation.withdrawAward', async (ctx, input: { awardId: Id; reason: string }) => {
  const row = await awardOf(ctx, input.awardId, true);
  await covered(ctx, DELIVER, row);
  ctx.expectVersion(row.version);
  if (row.decision !== 'approved' || row.settlement === 'paid' || row.settlement === 'reversed' || row.delivery === 'exported') fail('withdrawal_not_allowed');
  if (row.delivery === 'accepted' || row.delivery === 'submitted') {
    const payroll = payInputs();
    if (payroll.status === 'unsupported') fail('payroll_unsupported', 'unsupported');
    if ((await payroll.port.withdraw(ctx, keyOf(row))).status !== 'accepted') fail('withdrawal_not_allowed');
  }
  const saved = await updateAward(ctx, row, { decision: 'cancelled', delivery: 'withdrawn', deliveryReason: required(input.reason) });
  await auditAward(ctx, 'withdrawn', saved);
  await publish(ctx, awardDeliveryChanged, { subject: { kind: awardKind, id: saved.id }, data: { awardId: saved.id } });
  return saved;
});

export type SettlementInput = { awardId: Id; confirmation?: { state: Exclude<Settlement, 'unknown'>; paidOn?: LocalDate; evidence: string } }
  | { external: { legalEntityId: Id; relationshipId: Id; paidOn: LocalDate; evidence: string } };

export const recordSettlement = defineCommand('compensation.recordAwardSettlement', async (ctx, input: SettlementInput) => {
  if ('external' in input) {
    const { external } = input;
    const subject = await employment(ctx, external.relationshipId, external.legalEntityId);
    await covered(ctx, DELIVER, subject);
    await lockLedger(ctx, external.legalEntityId);
    const [history] = await ctx.tx.insert(paymentHistory).values({ ...external, evidence: required(external.evidence), personId: subject.personId, organizationId: ctx.organization.id }).onConflictDoNothing().returning();
    if (!history) fail('duplicate_payment');
    await recordAuditEvent(ctx, { action: 'compensation.award.external_payment_recorded', subject: { ...subject, kind: awardKind, id: history.id }, changes: [{ table: paymentHistory, id: history.id, fields: [paymentHistory.paidOn, paymentHistory.evidence] }] });
    return { id: history.id, settlement: 'paid' as const };
  }
  const row = await awardOf(ctx, input.awardId, true);
  await covered(ctx, DELIVER, row);
  ctx.expectVersion(row.version);
  if (row.decision !== 'approved' || !['exported', 'accepted', 'submitted'].includes(row.delivery)) fail('invalid_state');
  let settlement: Settlement;
  let evidence: string | null;
  if (input.confirmation) {
    if (row.delivery !== 'exported') fail('invalid_state');
    settlement = input.confirmation.state;
    evidence = required(input.confirmation.evidence);
    if (settlement === 'paid' && !input.confirmation.paidOn) fail('paid_date_required', 'invalid_input');
  }
  else {
    const payroll = payInputs();
    if (payroll.status === 'unsupported' || row.delivery === 'exported') fail('payroll_unsupported', 'unsupported');
    settlement = (await payroll.port.status(ctx, [keyOf(row)])).get(keyOf(row)) ?? 'unknown';
    evidence = null;
  }
  if ((row.settlement === 'paid' && settlement !== 'paid' && settlement !== 'reversed') || (row.settlement === 'reversed' && settlement !== 'reversed') || (settlement === 'reversed' && row.settlement !== 'paid' && row.settlement !== 'reversed')) fail('invalid_settlement');
  const paidOn = settlement === 'paid' ? input.confirmation?.paidOn ?? row.paidOn ?? row.payment : row.paidOn;
  if (row.nature === 'profit_sharing') await lockLedger(ctx, row.legalEntityId);
  const saved = await updateAward(ctx, row, { settlement, paidOn, settlementEvidence: evidence });
  await auditAward(ctx, 'settlement_recorded', saved);
  return saved;
});

export const recordRecovery = defineCommand('compensation.recordAwardRecovery', async (ctx, input: { awardId: Id; amount: string; reason: string }) => {
  const row = await awardOf(ctx, input.awardId, true);
  await covered(ctx, DELIVER, row);
  if (row.settlement !== 'paid' || row.amount === null) fail('recovery_requires_payment');
  const amount = roundAward(nonnegative(input.amount, row.currency));
  const entries = await ctx.tx.select().from(recovery).where(and(eq(recovery.organizationId, ctx.organization.id), eq(recovery.awardId, row.id)));
  if (!amount.isPositive() || Money.sum(entries.map(entry => Money.parse(entry.amount, row.currency)), row.currency).plus(amount).compare(Money.parse(row.amount, row.currency)) > 0) fail('recovery_exceeds_paid');
  const [saved] = await ctx.tx.insert(recovery).values({ organizationId: ctx.organization.id, awardId: row.id, reason: required(input.reason), amount: amount.toDecimalString() }).returning();
  await recordAuditEvent(ctx, { action: 'compensation.award.recovery_recorded', subject: { kind: awardKind, id: row.id, personId: row.personId, employmentRelationshipId: row.relationshipId, legalEntityId: row.legalEntityId }, changes: [{ table: recovery, id: saved!.id, fields: [recovery.amount, recovery.reason] }] });
  return saved!;
});

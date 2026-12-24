/**
 * One-off entries of an open run: a line that names the Pay Element directly, with a quantity, an
 * amount typed in or valued by one of the four Calculation Kinds, and a note. An entry is never
 * changed: it is removed while the run is open and added again; once the run is submitted it is
 * part of the candidate set, and once approved it is untouchable (a correction is a new line on a
 * later run).
 *
 * About one person: the command authorises the write through the access module
 * (`huvela.payroll.prepare`, `payroll_financial`), and the adder becomes a preparer of the revision.
 */
import { and, eq } from 'drizzle-orm';
import { authorize } from '../../../kernel/access';
import { recordAuditEvent } from '../../../kernel/audit';
import { type CommandContext, defineCommand } from '../../../kernel/http';
import { type Id, newId } from '../../../kernel/ids';
import { currency as currencyOf } from '../../../kernel/quantities';
import { getLegalEntity } from '../../../kernel/structure';
import { factsMany } from '../../people';
import { type CalculationOperands, basePay, elementsForPayroll, valueInputLine } from '../../pay';
import { isOpenForInputs } from '../runs/domain/lifecycle';
import { notFound, refuse } from '../runs/errors';
import { actorId, payrollEntryKind } from '../runs/kinds';
import { lockRun, markPreparer } from '../runs/store';
import { payrollEntry } from './schema';

export interface AddEntryInput {
  readonly runId: Id;
  readonly relationshipId: Id;
  readonly elementId: Id;
  readonly quantity?: string | null;
  /** A typed amount (`entered`); leave it out to value the line with `calculation`. */
  readonly amount?: string | null;
  /**
   * A Calculation Kind and its operands. For `rate_of_base` only `rate` is given: the base is the
   * relationship's monthly base pay on the period's last day.
   */
  readonly calculation?:
    | { readonly kind: 'fixed_amount'; readonly amount: string }
    | { readonly kind: 'rate_of_base'; readonly rate: string }
    | { readonly kind: 'quantity_times_unit'; readonly quantity: string; readonly unitValue: string }
    | null;
  readonly note?: string | null;
}

const DECIMAL = /^-?\d{1,12}(?:\.\d{1,6})?$/;

/** Adds an entry to an open run, authorised as a write of `payroll_financial` about the person. */
export const addEntry = defineCommand('payroll.addEntry', async (ctx, input: AddEntryInput): Promise<{ id: Id }> => writeEntry(ctx, input, { authorise: true }));

/**
 * The entry's write path: checks the run, the relationship, the element and the operands, then
 * stores the entry and marks the actor a preparer. `addEntry` authorises it; the demo story, whose
 * loader holds no Grant, writes through it directly.
 */
export async function writeEntry(ctx: CommandContext, input: AddEntryInput, options: { authorise: boolean }): Promise<{ id: Id }> {
  const run = await lockRun(ctx, input.runId);
  if (!isOpenForInputs(run.state)) throw refuse('domain_rule_violated', 'run_not_open');
  if (run.relationshipId && run.relationshipId !== input.relationshipId) throw refuse('domain_rule_violated', 'individual_run_relationship', ['relationshipId']);
  const relationship = (await factsMany(ctx, { relationshipIds: [input.relationshipId], date: run.periodTo, groups: [] })).get(input.relationshipId);
  if (!relationship) throw notFound('employment_relationship');
  if (relationship.legalEntityId !== run.legalEntityId) throw refuse('domain_rule_violated', 'entry_other_entity', ['relationshipId']);
  if (options.authorise) {
    await authorize(ctx, {
      capability: 'huvela.payroll.prepare',
      subject: { personId: relationship.personId, relationshipId: input.relationshipId, legalEntityId: run.legalEntityId },
      classes: ['payroll_financial'],
    });
  }
  const { elements } = await elementsForPayroll(ctx, { legalEntityId: run.legalEntityId, elementIds: [input.elementId], date: run.periodFrom });
  const element = elements.get(input.elementId);
  if (!element || element.archived) throw notFound('pay_element');
  if (element.recurrence === 'recurring') throw refuse('domain_rule_violated', 'element_recurring_only', ['elementId']);
  const entity = await getLegalEntity(ctx, { id: run.legalEntityId });
  const currency = currencyOf(entity.currency).code;
  const quantity = input.quantity?.trim() || null;
  if (quantity !== null && !DECIMAL.test(quantity)) throw refuse('invalid_input', 'quantity', ['quantity']);
  let amount: string | null = null;
  let derivation: Record<string, unknown> = { kind: 'entered' };
  if (input.calculation) {
    let operands: CalculationOperands;
    if (input.calculation.kind === 'rate_of_base') {
      const reading = await basePay(ctx, { relationshipId: input.relationshipId, date: run.periodTo });
      if (reading.state !== 'known' || reading.value.amount === null || reading.value.payUnit !== 'monthly') throw refuse('domain_rule_violated', 'base_pay_not_monthly', ['calculation']);
      operands = { kind: 'rate_of_base', rate: input.calculation.rate, base: reading.value.amount, baseSource: 'base_pay', baseRef: reading.id };
    }
    else {
      operands = input.calculation;
    }
    const valued = valueInputLine({ allowed: element.calculationKinds, operands, currency });
    if (!valued.ok) throw refuse('invalid_input', valued.issue.labelKey.split('.').at(-1) ?? 'operand', ['calculation']);
    amount = valued.amount;
    derivation = valued.derivation as unknown as Record<string, unknown>;
  }
  else if (input.amount !== undefined && input.amount !== null && input.amount.trim() !== '') {
    if (!DECIMAL.test(input.amount.trim())) throw refuse('invalid_input', 'amount', ['amount']);
    amount = input.amount.trim();
  }
  if (amount === null && quantity === null) throw refuse('invalid_input', 'entry_empty', ['amount']);
  const id = newId();
  await ctx.tx.insert(payrollEntry).values({
    id,
    organizationId: ctx.organization.id,
    runId: run.id,
    revision: run.revision,
    relationshipId: input.relationshipId,
    personId: relationship.personId,
    legalEntityId: run.legalEntityId,
    elementId: element.id,
    quantity,
    unit: element.inputUnit,
    valueAmount: amount,
    valueCurrency: amount === null ? null : currency,
    derivation,
    note: input.note?.trim() || null,
    createdBy: actorId(ctx),
  });
  await markPreparer(ctx, run, 'entry_added');
  await recordAuditEvent(ctx, {
    action: 'payroll.payroll_entry.added',
    subject: { kind: payrollEntryKind, id, legalEntityId: run.legalEntityId, personId: relationship.personId, employmentRelationshipId: input.relationshipId },
    changes: [{ table: payrollEntry, id, fields: [payrollEntry.elementId, payrollEntry.quantity, payrollEntry.valueAmount, payrollEntry.note] }],
  });
  return { id };
}

/** Removes an entry of an open run, with a reason. */
export const removeEntry = defineCommand('payroll.removeEntry', async (ctx, input: { runId: Id; entryId: Id; reason: string }): Promise<{ id: Id }> => {
  const run = await lockRun(ctx, input.runId);
  if (!isOpenForInputs(run.state)) throw refuse('domain_rule_violated', 'run_not_open');
  const [entry] = await ctx.tx.select().from(payrollEntry)
    .where(and(eq(payrollEntry.organizationId, ctx.organization.id), eq(payrollEntry.id, input.entryId), eq(payrollEntry.runId, run.id)))
    .limit(1);
  if (!entry || entry.removedAt) throw notFound('payroll_entry');
  const reason = input.reason.trim();
  if (reason.length === 0) throw refuse('invalid_input', 'reason_required', ['reason']);
  await authorize(ctx, {
    capability: 'huvela.payroll.prepare',
    subject: { personId: entry.personId, relationshipId: entry.relationshipId, legalEntityId: entry.legalEntityId },
    classes: ['payroll_financial'],
  });
  await ctx.tx.update(payrollEntry)
    .set({ removedAt: ctx.clock.now(), removedBy: actorId(ctx) })
    .where(and(eq(payrollEntry.organizationId, ctx.organization.id), eq(payrollEntry.id, entry.id)));
  await markPreparer(ctx, run, 'entry_removed');
  await recordAuditEvent(ctx, {
    action: 'payroll.payroll_entry.removed',
    subject: { kind: payrollEntryKind, id: entry.id, legalEntityId: entry.legalEntityId, personId: entry.personId, employmentRelationshipId: entry.relationshipId },
    reason,
    changes: [{ table: payrollEntry, id: entry.id, fields: [payrollEntry.removedAt] }],
  });
  return { id: entry.id };
});

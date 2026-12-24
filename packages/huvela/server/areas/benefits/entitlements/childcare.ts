import { and, eq } from 'drizzle-orm';
import { authorize } from '../../../kernel/access';
import { recordAuditEvent } from '../../../kernel/audit';
import { portFor } from '../../../kernel/country';
import { getDocument } from '../../../kernel/documents';
import { defineCommand } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import { Money } from '../../../kernel/quantities';
import { resolveRuleParameter } from '../../../kernel/rules';
import { getLegalEntity } from '../../../kernel/structure';
import { LocalDate, today } from '../../../kernel/time';
import { activeDesignationFacts } from '../../people';
import { dependantCoverageOn, lastChange } from '../enrolments/enrolments';
import { benefitsEnrolment as e } from '../enrolments/schema';
import { plansOn } from '../plans/plans';
import { benefitValueParameters, benefitsRegulation } from '../plans/ports';
import { MANAGE, enrolmentKind, refuse } from '../shared';
import { benefitsChildcareReceipt as receipt } from './schema';

/** Approves a single consolidated receipt for one dependant and expense month. */
export const approveChildcareReceipt = defineCommand('benefits.approveChildcareReceipt', async (ctx, input: {
  enrolmentId: Id; designationId: Id; receiptId: Id; expenseOn: LocalDate; amount: string;
}) => {
  const date = LocalDate.parse(input.expenseOn);
  const [row] = await ctx.tx.select().from(e).where(and(eq(e.organizationId, ctx.organization.id), eq(e.id, input.enrolmentId))).for('update');
  if (!row) throw refuse('not_found', 'enrolment_not_found');
  const { personId, relationshipId, legalEntityId } = row;
  await authorize(ctx, { capability: MANAGE, subject: { personId, relationshipId, legalEntityId }, classes: ['personal_identity', 'payroll_financial'] });
  const entity = await getLegalEntity(ctx, { id: legalEntityId });
  if (date > today(ctx.clock, entity.timeZone) || row.from > date || row.requestState !== 'approved') throw refuse('invalid_input', 'invalid_childcare_receipt');
  const [plan] = await plansOn(ctx, { planId: row.planId, legalEntityId, date });
  const change = await lastChange(ctx, row.id, date);
  if (plan?.kind !== 'childcare' || (change && change.participation !== 'active')
    || !(await dependantCoverageOn(ctx, row.id, date)).has(input.designationId)) throw refuse('domain_rule_violated', 'childcare_not_covered');
  const dependant = await activeDesignationFacts(ctx, { id: input.designationId, personId, relationshipId, legalEntityId, purpose: 'benefits.childcare', on: date });
  if (!dependant?.birthDate) throw refuse('domain_rule_violated', 'childcare_not_covered');
  const [cap, age] = await Promise.all([benefitValueParameters.childcare_cap, benefitValueParameters.childcare_max_age]
    .map(parameter => resolveRuleParameter(ctx, { parameter, relationshipId, date })));
  const ceiling = portFor(entity, benefitsRegulation, date).childcareMaxAgeMonths;
  if (!cap || !age || cap.status !== 'resolved' || age.status !== 'resolved' || !cap.winner || !age.winner || !cap.value || typeof cap.value !== 'object'
    || typeof age.value !== 'number' || cap.value.currency !== plan.terms.currency || cap.value.unit !== 'per_month'
    || !['collective_agreement', 'individual_agreement'].includes(cap.winner.source)
    || !['collective_agreement', 'individual_agreement'].includes(age.winner.source) || ceiling === undefined) {
    throw refuse('domain_rule_violated', 'childcare_instrument_needs_review');
  }
  if (date < dependant.birthDate || date >= LocalDate.addMonths(dependant.birthDate, Math.min(ceiling, age.value) + 1)) {
    throw refuse('domain_rule_violated', 'childcare_age_limit');
  }
  const document = await getDocument(ctx, { id: input.receiptId });
  if (!document.current || document.state !== 'issued' || document.dataClass !== 'payroll_financial' || document.personId !== personId
    || document.relationshipId !== relationshipId || document.legalEntityId !== legalEntityId || !/^\d{1,12}(\.\d{1,2})?$/.test(input.amount)) {
    throw refuse('invalid_input', 'invalid_childcare_receipt');
  }
  const expense = Money.parse(input.amount, plan.terms.currency);
  const limit = Money.parse(cap.value.amount, cap.value.currency);
  if (expense.isZero() || limit.isZero()) throw refuse('invalid_input', 'invalid_childcare_receipt');
  const amount = (expense.compare(limit) <= 0 ? expense : limit).toJSON().amount;
  const [saved] = await ctx.tx.insert(receipt).values({ organizationId: ctx.organization.id, enrolmentId: row.id, dependantId: dependant.dependantId,
    receiptId: document.id, receiptHash: document.current.sha256, expenseOn: date, month: LocalDate.startOfMonth(date), amount, currency: cap.value.currency,
    evidence: { versionId: document.current.id, cap: cap.winner.id, age: age.winner.id, packRelease: cap.pack.release } }).onConflictDoNothing().returning();
  if (!saved) throw refuse('domain_rule_violated', 'childcare_receipt_already_approved');
  await recordAuditEvent(ctx, { action: 'benefits.childcare_receipt.approved', subject: { kind: enrolmentKind, id: row.id, personId, employmentRelationshipId: relationshipId, legalEntityId },
    changes: [{ table: receipt, id: saved.id, fields: [receipt.dependantId, receipt.receiptId, receipt.expenseOn, receipt.amount, receipt.currency, receipt.evidence] }] });
  return { id: saved.id, amount, currency: saved.currency };
});

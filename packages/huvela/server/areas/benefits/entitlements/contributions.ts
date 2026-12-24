import { and, eq, inArray, lte } from 'drizzle-orm';
import { authorize, readWithAccess } from '../../../kernel/access';
import { recordAuditEvent } from '../../../kernel/audit';
import { type CommandContext, type OperationContext, defineQuery } from '../../../kernel/http';
import { Id } from '../../../kernel/ids';
import { relationshipFacts } from '../../../kernel/people-port';
import { defineStream, reportWrite } from '../../../kernel/periods';
import { Money } from '../../../kernel/quantities';
import { LocalDate } from '../../../kernel/time';
import { authorisations, planAdhesionReference } from '../../pay';
import { lastChange } from '../enrolments/enrolments';
import { benefitsEnrolment as e } from '../enrolments/schema';
import { plansOn } from '../plans/plans';
import { VIEW, enrolmentKind } from '../shared';
import { type BenefitPeriod, estimate } from './entitlements';
import { benefitsContributionSnapshot as s } from './schema';

export const contributionType = 'benefits.employee_contribution';
export const benefitContributionStream = defineStream('benefits.employee_contribution');

/** Internal evidence seam for an already authorized Payroll decision. */
export async function contributionDifferenceBasis(ctx: OperationContext, input: { snapshotId: Id; inputSetId: Id; legalEntityId: Id; relationshipId: Id }) {
  const [match] = await ctx.tx.select({ snapshot: s, enrolmentId: e.id, planId: e.planId }).from(s)
    .innerJoin(e, and(eq(e.organizationId, s.organizationId), eq(e.id, s.enrolmentId)))
    .where(and(eq(s.organizationId, ctx.organization.id), eq(s.id, input.snapshotId), eq(s.inputSetId, input.inputSetId),
      eq(e.legalEntityId, input.legalEntityId), eq(e.relationshipId, input.relationshipId)));
  return match ?? null;
}

/** References only, for a Payroll decision already authorized for this relationship. */
export async function frozenContributionReferences(ctx: OperationContext, scope: { inputSetId: Id; relationshipId: Id }): Promise<readonly Id[]> {
  const rows = await ctx.tx.select({ id: s.id }).from(s)
    .innerJoin(e, and(eq(e.organizationId, s.organizationId), eq(e.id, s.enrolmentId)))
    .where(and(eq(s.organizationId, ctx.organization.id), eq(s.inputSetId, scope.inputSetId), eq(e.relationshipId, scope.relationshipId)))
    .orderBy(s.id);
  return rows.map(row => row.id);
}

export async function reportContributionAuthorityChange(ctx: CommandContext, input: { relationshipId: Id; authorisationId: Id; effectiveDate: LocalDate }) {
  const [row] = await ctx.tx.select({ id: e.id, legalEntityId: e.legalEntityId, personId: e.personId }).from(e)
    .where(and(eq(e.organizationId, ctx.organization.id), eq(e.relationshipId, input.relationshipId), eq(e.authorisationId, input.authorisationId))).limit(1);
  if (!row) return;
  const impacts = await reportWrite(ctx, { stream: benefitContributionStream.name, subjectId: input.relationshipId, from: input.effectiveDate, to: null,
    cause: { kind: 'pay_authorisation', id: input.authorisationId } });
  if (impacts > 0) await recordAuditEvent(ctx, { action: 'benefits.contribution.authority_changed', subject: { kind: enrolmentKind, id: row.id,
    personId: row.personId, legalEntityId: row.legalEntityId, employmentRelationshipId: input.relationshipId } });
}

export async function freezeContributions(ctx: CommandContext, scope: { runId: Id; periodFrom: LocalDate; periodTo: LocalDate; legalEntityId: Id }, inputSetId: Id,
  facts: readonly { factType: string; sourceRef?: string | null; amount?: string | null; currency?: string | null; detail?: Readonly<Record<string, unknown>>; relationshipId: Id; personId: Id }[]) {
  for (const fact of facts) {
    if (fact.factType !== contributionType || !fact.sourceRef || !fact.amount || !fact.currency || !fact.detail) continue;
    const enrolmentId = Id.parse(fact.sourceRef);
    const [row] = await ctx.tx.insert(s).values({ organizationId: ctx.organization.id, enrolmentId, inputSetId, runId: scope.runId,
      periodFrom: scope.periodFrom, periodTo: scope.periodTo, amount: fact.amount, currency: fact.currency, evidence: fact.detail }).returning();
    await recordAuditEvent(ctx, { action: 'benefits.contribution.frozen', subject: { kind: enrolmentKind, id: enrolmentId,
      personId: fact.personId, employmentRelationshipId: fact.relationshipId, legalEntityId: scope.legalEntityId },
    changes: [{ table: s, id: row!.id, fields: [s.periodFrom, s.periodTo, s.amount, s.currency, s.evidence] }] });
  }
}

export const contributionSnapshots = defineQuery('benefits.contributionSnapshots', async (ctx, input: { enrolmentId: Id }) =>
  readWithAccess(ctx, { capability: VIEW, subjectKind: enrolmentKind, tables: [s, e],
    subject: { person: e.personId, relationship: e.relationshipId, legalEntity: e.legalEntityId },
    fields: { inputSetId: ['payroll_financial'], runId: ['payroll_financial'], periodFrom: ['payroll_financial'], periodTo: ['payroll_financial'] },
    query: ({ where, select }) => ctx.tx.select({ id: s.id, inputSetId: s.inputSetId, runId: s.runId, periodFrom: s.periodFrom,
      periodTo: s.periodTo, amount: s.amount, currency: s.currency, evidence: s.evidence, ...select }).from(s)
      .innerJoin(e, and(eq(e.organizationId, s.organizationId), eq(e.id, s.enrolmentId)))
      .where(and(eq(s.organizationId, ctx.organization.id), eq(s.enrolmentId, input.enrolmentId), where)).orderBy(s.periodFrom, s.id) }));

/** A next-period review candidate, never authority to post another deduction. */
export const contributionAdjustment = defineQuery('benefits.contributionAdjustment', async (ctx, input: { snapshotId: Id }) => {
  const [match] = await ctx.tx.select({ snapshot: s, enrolment: e }).from(s)
    .innerJoin(e, and(eq(e.organizationId, s.organizationId), eq(e.id, s.enrolmentId)))
    .where(and(eq(s.organizationId, ctx.organization.id), eq(s.id, input.snapshotId)));
  if (!match) return null;
  const { snapshot, enrolment } = match;
  await authorize(ctx, { capability: VIEW, subject: { personId: enrolment.personId, legalEntityId: enrolment.legalEntityId,
    relationshipId: enrolment.relationshipId }, classes: ['payroll_financial'] });
  // Project and log the frozen amount before comparing it to current authority and valuation.
  const visible = (await contributionSnapshots(ctx, { enrolmentId: enrolment.id })).find(row => row.id === snapshot.id);
  if (!visible?.amount || !visible.currency) return null;
  const period = { from: snapshot.periodFrom, to: snapshot.periodTo };
  const current = (await contributionFacts(ctx, { legalEntityId: enrolment.legalEntityId, relationshipIds: [enrolment.relationshipId], period }))
    .find(row => row.enrolmentId === enrolment.id);
  const nextPeriodFrom = LocalDate.addDays(period.to, 1);
  if (!current || current.currency !== visible.currency) return { state: 'needs_review' as const, snapshotId: snapshot.id, period, nextPeriodFrom };
  const delta = Money.parse(current.amount, current.currency).minus(Money.parse(visible.amount, visible.currency));
  return { state: delta.isZero() ? 'unchanged' as const : 'difference' as const, snapshotId: snapshot.id, period, nextPeriodFrom, difference: delta.toJSON() };
});

/** Exact fixed-month contributions only. Missing, expired or contradicted authority produces no candidate. */
export async function contributionFacts(ctx: OperationContext, input: { legalEntityId: Id; relationshipIds: readonly Id[]; period: BenefitPeriod }) {
  const { from, to } = input.period;
  if (from !== LocalDate.startOfMonth(from) || to !== LocalDate.endOfMonth(from) || !input.relationshipIds.length) return [];
  const rows = await ctx.tx.select().from(e).where(and(eq(e.organizationId, ctx.organization.id), eq(e.legalEntityId, input.legalEntityId),
    eq(e.requestState, 'approved'), inArray(e.relationshipId, input.relationshipIds), lte(e.from, from))).orderBy(e.id);
  const ids = rows.flatMap(row => row.authorisationId ? [row.authorisationId] : []);
  const first = await authorisations(ctx, { ids, date: from });
  const last = await authorisations(ctx, { ids, date: to });
  const plans = await plansOn(ctx, { legalEntityId: input.legalEntityId, date: from });
  const employment = new Map((await relationshipFacts(ctx, { relationshipIds: input.relationshipIds, on: to }))
    .map(item => [item.relationshipId, item]));
  const out = [];
  for (const row of rows) {
    if (!row.authorisationId) continue;
    const facts = employment.get(row.relationshipId);
    if (!facts || facts.start > from || (facts.end !== null && facts.end < to)) continue;
    const entry = first.get(row.authorisationId);
    if (entry?.state !== 'active' || last.get(row.authorisationId)?.state !== 'active'
      || entry.basis !== 'plan_adhesion' || entry.relationshipId !== row.relationshipId) continue;
    const offered = plans.find(item => item.id === row.planId);
    const plan = offered?.terms;
    const transport = offered?.kind === 'transport';
    if (plan?.id !== row.planVersionId || plan.counting !== (transport ? 'planned_presential_days' : 'fixed_monthly') || (plan.until && plan.until <= to)) continue;
    const start = await lastChange(ctx, row.id, from);
    const end = await lastChange(ctx, row.id, to);
    if (start?.id !== end?.id || (start && (start.participation !== 'active' || start.option !== row.option))) continue;
    const option = plan.options.find(item => item.code === row.option);
    if (!option || (!transport && Money.parse(option.employee, plan.currency).isZero())) continue;
    const reference = planAdhesionReference({ relationshipId: row.relationshipId, planVersionId: plan.id, option: row.option,
      validFrom: row.from, amount: option.employee, currency: plan.currency,
      ...(transport ? { valuation: 'statutory_transport' } : {}) });
    if (entry.reference !== reference) continue;
    const value = transport ? await estimate(ctx, row, input.period) : null;
    if (transport && (value?.state !== 'estimated' || Money.parse(value.employee.amount, plan.currency).isZero())) continue;
    out.push({ enrolmentId: row.id, relationshipId: row.relationshipId, personId: row.personId, planId: row.planId,
      planVersionId: plan.id, authorisationId: row.authorisationId, amount: value?.state === 'estimated' ? value.employee.amount : option.employee,
      currency: plan.currency, transport: value?.state === 'estimated' ? value.transport : undefined });
  }
  return out;
}

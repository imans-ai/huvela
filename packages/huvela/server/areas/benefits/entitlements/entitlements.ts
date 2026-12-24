import { and, eq, getTableColumns, inArray, lte } from 'drizzle-orm';
import { readWithAccess } from '../../../kernel/access';
import { calendarOfRelationship, isBusinessDay } from '../../../kernel/calendar';
import { type OperationContext, defineQuery } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import { Money, Ratio } from '../../../kernel/quantities';
import { resolveRuleParameter } from '../../../kernel/rules';
import { LocalDate } from '../../../kernel/time';
import { transportShare } from '../../pay';
import { lastChange } from '../enrolments/enrolments';
import { benefitsEnrolment as e } from '../enrolments/schema';
import { plansOn } from '../plans/plans';
import { benefitValueParameters } from '../plans/ports';
import { SELF, VIEW, enrolmentKind, refuse, requirePermission } from '../shared';
import { transportOn } from '../transport/transport';
import { type BenefitDay, countBenefitDays } from './domain/count';
import { lapsesFor, provisionalValue } from './lapsed';

export interface BenefitPeriod { readonly from: LocalDate; readonly to: LocalDate }
type Scope = { readonly relationshipId?: Id; readonly legalEntityId?: Id; readonly period: BenefitPeriod; readonly self?: boolean };
type Row = typeof e.$inferSelect;

export async function estimate(ctx: OperationContext, row: Pick<Row, 'id' | 'planId' | 'relationshipId' | 'legalEntityId' | 'from' | 'option'>, period: BenefitPeriod) {
  const from = LocalDate.max(row.from, period.from);
  const [plan] = await plansOn(ctx, { legalEntityId: row.legalEntityId, planId: row.planId, date: from });
  const review = (reason: string) => ({ enrolmentId: row.id, planId: row.planId, state: 'needs_review' as const, reason });
  if (!plan || (plan.terms.until && plan.terms.until <= period.to)) return review('plan_version_boundary');
  const initial = await lastChange(ctx, row.id, from);
  const end = await lastChange(ctx, row.id, period.to);
  if (initial?.id !== end?.id) return review('enrolment_change_in_period');
  if (initial && initial.participation !== 'active') return null;
  const option = plan.terms.options.find(item => item.code === (initial?.option ?? row.option));
  if (!option || option.parameter === 'childcare_cap' || plan.terms.counting === 'manual') return review('value_not_resolved');
  if (plan.terms.exclusions?.some(code => code !== 'holiday')) return review('attendance_not_confirmed');
  const transport = plan.kind === 'transport' ? await transportOn(ctx, row.relationshipId, from) : undefined;
  if (plan.kind === 'transport' && (!transport || transport.state !== 'uses'
    || transport.id !== (await transportOn(ctx, row.relationshipId, period.to))?.id || plan.terms.counting !== 'planned_presential_days')) return review('transport_not_confirmed');
  const working = plan.terms.counting === 'planned_working_days' || plan.terms.counting === 'planned_presential_days';
  if (plan.terms.counting === 'planned_presential_days' && !transport) return review('presential_pattern_unavailable');
  const needsCalendar = working || plan.terms.exclusions?.includes('holiday');
  const days: BenefitDay[] = [];
  for (let date = from; date <= period.to; date = LocalDate.addDays(date, 1)) {
    const result = needsCalendar ? await isBusinessDay(ctx, { calendar: await calendarOfRelationship(ctx, { relationshipId: row.relationshipId, date }), date, dayKind: 'labour' }) : null;
    if (result?.status === 'stale_dataset') return review('calendar_not_confirmed');
    const weekday = LocalDate.dayOfWeek(date) || 7;
    days.push({ date, working: result?.business ?? true, presential: transport?.presentialDays.includes(weekday) ?? false,
      exclusions: result?.holidays.length ? ['holiday'] : [] });
  }
  const count = countBenefitDays(plan.terms.counting, days, plan.terms.exclusions ?? []);
  if (!count) return review('value_not_resolved');
  if (transport) {
    const currency = plan.terms.currency;
    const daily = transport.lines.reduce((sum, line) => sum.plus(Money.parse(line.fare, currency).times(Ratio.of(line.trips))), Money.zero(currency));
    const cost = daily.times(Ratio.of(count.quantity)).round({ mode: 'half_even', point: 'transport_cost', scale: daily.currency.exponent });
    const share = await transportShare(ctx, { relationshipId: row.relationshipId, cost: cost.toJSON(), period });
    if (share.verdict === 'needs_review') return review('transport_valuation_needs_review');
    const employee = Money.parse(share.amount, currency);
    return { enrolmentId: row.id, planId: row.planId, versionId: plan.terms.id, state: 'estimated' as const, ...count, valuePin: null,
      credit: cost.toJSON(), employer: cost.minus(employee).toJSON(), employee: employee.toJSON(), transport: { declarationId: transport.id, verdict: share.verdict } };
  }
  if (!Money.parse(option.employee, plan.terms.currency).isZero()) return review('contribution_not_confirmed');
  let unit = Money.parse(option.employer, plan.terms.currency);
  type ValuePin = { parameter: string; winner: string; packRelease: string;
    provisional?: { clauseId: Id; reviewOn: LocalDate | null; requiresReview: boolean }; };
  let valuePin: ValuePin | null = null;
  if (option.parameter) {
    const parameter = benefitValueParameters[option.parameter];
    if ((parameter.unit === 'per_month') !== (plan.terms.counting === 'fixed_monthly')) return review('value_unit_mismatch');
    // A version or applicability change inside the period must not price the entire period on either side of the change.
    let lapses: Awaited<ReturnType<typeof lapsesFor>> | undefined;
    for (const day of days) {
      let resolved = await resolveRuleParameter(ctx, { parameter, relationshipId: row.relationshipId, date: day.date });
      let provisional: ValuePin['provisional'];
      if (resolved.status === 'needs_review' && resolved.reasonKey === 'huvela.rules.reasons.no_candidate') {
        lapses ??= await lapsesFor(ctx, row.legalEntityId, period.to);
        const prior = await provisionalValue(ctx, { parameter, relationshipId: row.relationshipId, date: day.date, reviews: lapses });
        if (prior?.state === 'stopped') return review('clause_stopped');
        if (prior?.state === 'provisional') {
          resolved = prior.previous;
          provisional = { clauseId: prior.clauseId, reviewOn: prior.reviewOn, requiresReview: prior.requiresReview };
        }
      }
      const { status, value, winner, pack } = resolved;
      if (status !== 'resolved' || !winner || !value || typeof value !== 'object' || value.currency !== plan.terms.currency) return review('value_not_resolved');
      if (valuePin && (valuePin.winner !== winner.id || valuePin.packRelease !== pack.release
        || valuePin.provisional?.clauseId !== provisional?.clauseId)) return review('value_changed_in_period');
      unit = Money.parse(value.amount, value.currency);
      valuePin = { parameter: parameter.key, winner: winner.id, packRelease: pack.release, ...(provisional ? { provisional } : {}) };
    }
  }
  const employer = unit.times(Ratio.of(count.quantity, 1)).round({ mode: 'half_even', point: 'benefit_entitlement', scale: unit.currency.exponent });
  return { enrolmentId: row.id, planId: row.planId, versionId: plan.terms.id, state: 'estimated' as const,
    ...count, valuePin, credit: undefined, transport: undefined, employer: employer.toJSON(), employee: Money.zero(unit.currency.code).toJSON() };
}

export type EstimatedEntitlement = Extract<Awaited<ReturnType<typeof estimate>>, { state: 'estimated' }>;

/** Payroll consumes review references, not the worker's benefit prices. */
export async function benefitLapseFacts(ctx: OperationContext, input: { legalEntityId: Id; relationshipIds: readonly Id[]; period: BenefitPeriod }) {
  if (!input.relationshipIds.length || !(await lapsesFor(ctx, input.legalEntityId, input.period.to)).length) return [];
  const rows = await ctx.tx.select().from(e).where(and(eq(e.organizationId, ctx.organization.id), eq(e.legalEntityId, input.legalEntityId),
    eq(e.requestState, 'approved'), lte(e.from, input.period.to), inArray(e.relationshipId, input.relationshipIds))).orderBy(e.id);
  const output = [];
  for (const row of rows) {
    const value = await estimate(ctx, row, input.period);
    const provisional = value?.state === 'estimated' ? value.valuePin?.provisional : null;
    if (provisional?.requiresReview) output.push({ relationshipId: row.relationshipId, personId: row.personId, sourceRef: row.id,
      detail: { clauseId: provisional.clauseId, reviewOn: provisional.reviewOn } });
  }
  return output;
}

export function parseBenefitPeriod(period: BenefitPeriod): BenefitPeriod {
  const from = LocalDate.parse(period.from);
  const to = LocalDate.parse(period.to);
  if (from > to || LocalDate.daysBetween(from, to) > 31) throw refuse('invalid_input', 'invalid_benefit_period');
  return { from, to };
}

export const entitlements = defineQuery('benefits.entitlements', async (ctx, scope: Scope) => {
  const { from, to } = parseBenefitPeriod(scope.period);
  if (!scope.relationshipId && !scope.legalEntityId) throw refuse('invalid_input', 'invalid_benefit_period');
  const rows = await readWithAccess(ctx, { capability: scope.self ? SELF : VIEW, selfOnly: scope.self ?? false, subjectKind: enrolmentKind,
    tables: e, subject: { person: e.personId, relationship: e.relationshipId, legalEntity: e.legalEntityId },
    query: ({ where, select }) => ctx.tx.select({ ...getTableColumns(e), ...select }).from(e).where(and(
      eq(e.organizationId, ctx.organization.id), eq(e.requestState, 'approved'), lte(e.from, to), where,
      scope.relationshipId ? eq(e.relationshipId, scope.relationshipId) : undefined, scope.legalEntityId ? eq(e.legalEntityId, scope.legalEntityId) : undefined,
    )).orderBy(e.id).limit(250) });
  const estimates = await Promise.all(rows.map(row => row.relationshipId && row.from && row.option
    ? estimate(ctx, { id: row.id, planId: row.planId!, legalEntityId: row.legalEntityId!, relationshipId: row.relationshipId, from: row.from, option: row.option }, { from, to })
    : null));
  return estimates.filter(value => value !== null);
});

export const costOf = defineQuery('benefits.costOf', async (ctx, input: Omit<Scope, 'self'>) => {
  if (!ctx.can('huvela.compensation.read')) throw refuse('no_permission', 'permission_required');
  return entitlements(ctx, input);
});

/** For analytics only: relationshipIds must come from its authorised Population Spine. */
export async function benefitCostFacts(ctx: OperationContext, input: {
  relationshipIds: readonly Id[];
  legalEntityId?: Id;
  period: BenefitPeriod;
}) {
  requirePermission(ctx, VIEW);
  if (!input.relationshipIds.length) return [];
  const { from, to } = input.period;
  const enrolments = await ctx.tx.select({ id: e.id, relationshipId: e.relationshipId, legalEntityId: e.legalEntityId, planId: e.planId,
    from: e.from, option: e.option }).from(e).where(and(eq(e.organizationId, ctx.organization.id), eq(e.requestState, 'approved'),
    inArray(e.relationshipId, input.relationshipIds), lte(e.from, to), input.legalEntityId ? eq(e.legalEntityId, input.legalEntityId) : undefined));
  const rows = [];
  for (let month = from; month <= to; month = LocalDate.addMonths(month, 1)) {
    const end = LocalDate.endOfMonth(month);
    for (const enrolment of enrolments) {
      if (enrolment.from > end) continue;
      const value = await estimate(ctx, enrolment, { from: month, to: end });
      if (value?.state === 'estimated') rows.push({ relationship: enrolment.relationshipId, from: month, to: end, ...value.employer });
    }
  }
  return rows;
}

/** Project current fixed monthly employer amounts for a caller that already authorized the subject. */
export async function rewardBenefitCosts(ctx: OperationContext, input: { relationshipId: Id; on: LocalDate }) {
  const rows = await ctx.tx.select().from(e).where(and(eq(e.organizationId, ctx.organization.id), eq(e.relationshipId, input.relationshipId),
    eq(e.requestState, 'approved'), lte(e.from, input.on)));
  const lines = [];
  let complete = true;
  for (const row of rows) {
    const change = await lastChange(ctx, row.id, input.on);
    if (change && change.participation !== 'active') continue;
    const [plan] = await plansOn(ctx, { legalEntityId: row.legalEntityId, planId: row.planId, date: input.on });
    const option = plan?.terms.options.find(option => option.code === (change?.option ?? row.option));
    if (!plan || !option || plan.terms.counting !== 'fixed_monthly' || option.parameter || plan.terms.exclusions?.length) {
      complete = false;
      continue;
    }
    const value = Money.parse(option.employer, plan.terms.currency).times(Ratio.of(12));
    lines.push({ name: plan.name, source: 'estimated' as const, benefitSource: plan.terms.source, ...value.toJSON() });
  }
  return { status: complete ? 'known' as const : 'partial' as const, lines };
}

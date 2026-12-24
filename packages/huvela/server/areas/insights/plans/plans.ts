import { and, desc, eq, inArray } from 'drizzle-orm';
import {
  type AddActionInput, type ClosePlanInput, type OriginKind, type PlanScope, type PlansFilter,
  actionPlanKind, activatePlan, addAction as addKernelAction, closePlan, draftPlan, plan, plans,
} from '../../../kernel/action-plans';
import { type AnalyticsResult, type EvaluateQuery, type StandardScope, definition, freeze, openResult } from '../../../kernel/analytics';
import { recordAuditEvent } from '../../../kernel/audit';
import { HuvelaError } from '../../../kernel/errors';
import { type Context, type OperationContext, defineCommand, defineQuery } from '../../../kernel/http';
import { Id, newId } from '../../../kernel/ids';
import { getEstablishment } from '../../../kernel/structure';
import { LocalDate, TimeZone, today } from '../../../kernel/time';
import { JUDGEMENTS, insightsPlanFinding, insightsPlanReview } from './schema';

export const METRIC_FINDING = 'insights.metric_finding';
export const PLANS_MANAGE = 'huvela.insights.plans_manage';
const VIEW = 'huvela.insights.view';

const byPlan = (ctx: Context, id: Id) => and(eq(insightsPlanFinding.organizationId, ctx.organization.id), eq(insightsPlanFinding.id, id));
const reviewsOf = (ctx: Context, id: Id) => and(eq(insightsPlanReview.organizationId, ctx.organization.id), eq(insightsPlanReview.planId, id));

async function readableResult(ctx: Context, id: Id): Promise<AnalyticsResult | null> {
  try {
    return await openResult(ctx, id);
  }
  catch (error) {
    if (HuvelaError.is(error, 'not_found') || HuvelaError.is(error, 'no_access')) return null;
    throw error;
  }
}

/** Ask Analytics to recheck the full stored Result, including its population and entitlements. */
export const metricFindingKind: OriginKind = {
  code: METRIC_FINDING,
  labelKey: 'huvela.insights.plans.origin',
  managePermission: PLANS_MANAGE,
  dataClass: 'employment',
  retention: 'insights.plan_findings',
  href: ({ id }) => `/huvela/insights/action-plans/${id}`,
  async visible(ctx, columns) {
    if (!ctx.can(VIEW)) return false;
    const findings = await ctx.tx.select({ id: insightsPlanFinding.id, resultId: insightsPlanFinding.baselineResultId })
      .from(insightsPlanFinding).where(eq(insightsPlanFinding.organizationId, ctx.organization.id));
    const readable = new Map<Id, boolean>();
    const visible: Id[] = [];
    for (const item of findings) {
      if (!readable.has(item.resultId)) readable.set(item.resultId, Boolean(await readableResult(ctx, item.resultId)));
      if (readable.get(item.resultId)) visible.push(item.id);
    }
    return visible.length > 0 ? inArray(columns.id, visible) : false;
  },
  async activationGuard(ctx, { id }) {
    const [finding] = await ctx.tx.select({ resultId: insightsPlanFinding.baselineResultId }).from(insightsPlanFinding).where(byPlan(ctx, id));
    return finding && await readableResult(ctx, finding.resultId) ? null : { i18nKey: 'huvela.insights.plans.errors.baseline' };
  },
};

function invalid(rule: string): never {
  throw new HuvelaError('invalid_input', { i18nKey: `huvela.insights.plans.errors.${rule}` });
}

function text(input: string): string {
  const value = input.trim();
  if (value.length < 1 || value.length > 2000) invalid('text');
  return value;
}

/** A finding cites one whole-scope number, never a caller supplied value or a person cell. */
function singleMetric(result: AnalyticsResult) {
  const [query] = result.queries;
  const [evaluation] = result.evaluations;
  const [cell] = evaluation?.cells ?? [];
  if (!query || !evaluation || !cell || result.queries.length !== 1 || evaluation.cells.length !== 1
    || evaluation.explanation.dimensions.length || Object.keys(query.filters ?? {}).length
    || cell.from !== query.period.from || cell.to !== query.period.to) return null;
  return { query, evaluation, cell };
}

async function kernelScope(ctx: Context, scope: StandardScope, on: LocalDate): Promise<PlanScope> {
  if (scope.kind === 'organization') return scope;
  const id = Id.parse(scope.id);
  if (scope.kind === 'unit') return { kind: 'unit', unitId: id };
  if (scope.kind === 'establishment') {
    const establishment = await getEstablishment(ctx, { id, on });
    return { kind: 'legal_entity', legalEntityId: establishment.legalEntityId };
  }
  return { kind: 'legal_entity', legalEntityId: id };
}

export type OpenActionPlanInput = {
  readonly id?: Id;
  readonly title: string;
  readonly ownerPersonId: Id;
  readonly finding: string;
  readonly hypothesis?: string;
  readonly expectedEffect?: { readonly target: number };
  readonly reviewOn: LocalDate;
} & ({ readonly query: EvaluateQuery; readonly baselineResultId?: never } | { readonly baselineResultId: Id; readonly query?: never });

export const openActionPlan = defineCommand('insights.openActionPlan', async (ctx, input: OpenActionPlanInput) => {
  if (!ctx.can(PLANS_MANAGE) || !ctx.can(VIEW)) throw new HuvelaError('no_permission');
  const finding = text(input.finding);
  const hypothesis = input.hypothesis?.trim() ? text(input.hypothesis) : null;
  const target = input.expectedEffect?.target ?? null;
  if (target !== null && !Number.isFinite(target)) invalid('target');
  if (!LocalDate.is(input.reviewOn)) invalid('date');
  const baseline = input.query
    ? await freeze(ctx, { ...input.query, compare: null }, { reason: 'Action Plan baseline' })
    : await openResult(ctx, input.baselineResultId);
  const metric = singleMetric(baseline);
  if (!metric) invalid('baseline');
  if (input.reviewOn <= metric.cell.to) invalid('date');
  const id = input.id ?? newId();
  await ctx.tx.insert(insightsPlanFinding).values({
    id, organizationId: ctx.organization.id, baselineResultId: baseline.id, finding, hypothesis, target,
    metric: metric.query.metric, definitionVersion: metric.evaluation.explanation.metric.version, reviewOn: input.reviewOn,
  });
  const result = await draftPlan(ctx, {
    id, originKind: METRIC_FINDING, originRef: id, title: input.title, ownerPersonId: input.ownerPersonId,
    scope: await kernelScope(ctx, metric.query.scope, metric.cell.to), dueOn: input.reviewOn,
  });
  await recordAuditEvent(ctx, {
    action: 'insights.finding.recorded', subject: { kind: actionPlanKind, id },
    changes: [{ table: insightsPlanFinding, id, fields: [insightsPlanFinding.baselineResultId, insightsPlanFinding.finding, insightsPlanFinding.hypothesis, insightsPlanFinding.target, insightsPlanFinding.reviewOn, insightsPlanFinding.metric, insightsPlanFinding.definitionVersion] }],
  });
  return result;
});

async function ownPlan(ctx: Context, planId: Id) {
  const view = await plan(ctx, { planId });
  if (view.originKind !== METRIC_FINDING) throw new HuvelaError('not_found');
  return view;
}

export const activateActionPlan = defineCommand('insights.activateActionPlan', async (ctx, input: { planId: Id }) => {
  const view = await ownPlan(ctx, input.planId);
  ctx.expectVersion(view.version);
  return activatePlan(ctx, input, { expectedVersion: view.version });
});

export const addAction = defineCommand('insights.addAction', async (ctx, input: AddActionInput) => {
  const view = await ownPlan(ctx, input.planId);
  ctx.expectVersion(view.version);
  return addKernelAction(ctx, input, { expectedVersion: view.version });
});

export const closeActionPlan = defineCommand('insights.closeActionPlan', async (ctx, input: ClosePlanInput) => {
  const view = await ownPlan(ctx, input.planId);
  ctx.expectVersion(view.version);
  return closePlan(ctx, input, { expectedVersion: view.version });
});

export interface RecordReviewInput {
  readonly planId: Id;
  readonly on: LocalDate;
  readonly observation: string;
  readonly judgement: (typeof JUDGEMENTS)[number];
}

function reviewPeriod(query: EvaluateQuery, on: LocalDate): EvaluateQuery['period'] {
  const { from, to } = query.period;
  if (from === LocalDate.startOfMonth(from) && to === LocalDate.endOfMonth(to) && on === LocalDate.endOfMonth(on)) {
    const start = LocalDate.parts(from);
    const end = LocalDate.parts(to);
    const months = (end.year - start.year) * 12 + end.month - start.month + 1;
    return { from: LocalDate.addMonths(LocalDate.startOfMonth(on), 1 - months), to: on };
  }
  return { from: LocalDate.addDays(on, -LocalDate.daysBetween(from, to)), to: on };
}

async function headcountEvidence(ctx: Context, metric: EvaluateQuery, on: LocalDate): Promise<Id | null> {
  try {
    const result = await freeze(ctx, {
      metric: 'people.headcount', scope: metric.scope, period: { from: on, to: on }, dimensions: [], filters: {}, granularity: 'total',
      ...(metric.asKnownAt ? { asKnownAt: metric.asKnownAt } : {}),
    }, { reason: 'Action Plan review headcount context' });
    return result.id;
  }
  catch (error) {
    if (HuvelaError.is(error, 'no_access') || HuvelaError.is(error, 'no_permission') || HuvelaError.is(error, 'not_found')) return null;
    throw error;
  }
}

async function populationChange(ctx: Context, baselineId: Id | null, followUpId: Id | null) {
  if (!baselineId || !followUpId) return 'unknown';
  const baseline = await readableResult(ctx, baselineId);
  const followUp = await readableResult(ctx, followUpId);
  const before = baseline && singleMetric(baseline)?.cell.value;
  const after = followUp && singleMetric(followUp)?.cell.value;
  if (before == null || before <= 0 || after == null) return 'unknown';
  return Math.abs(after - before) / before > 0.2 ? 'above_threshold' : 'within_threshold';
}

export const recordReview = defineCommand('insights.recordReview', async (ctx, input: RecordReviewInput) => {
  const [finding] = await ctx.tx.select().from(insightsPlanFinding).where(byPlan(ctx, input.planId)).for('update');
  if (!finding) throw new HuvelaError('not_found');
  const view = await ownPlan(ctx, input.planId);
  if (view.access !== 'manage') throw new HuvelaError('no_access');
  ctx.expectVersion(view.version);
  if (view.state !== 'active') throw new HuvelaError('domain_rule_violated', { i18nKey: 'huvela.insights.plans.errors.active' });
  const baseline = await openResult(ctx, finding.baselineResultId);
  const metric = singleMetric(baseline);
  if (!metric) invalid('baseline');
  if (!LocalDate.is(input.on) || input.on <= metric.cell.to || input.on > today(ctx.clock, TimeZone.utc)) invalid('date');
  if (!JUDGEMENTS.includes(input.judgement)) invalid('judgement');
  const observation = text(input.observation);
  const [existing] = await ctx.tx.select({ id: insightsPlanReview.id }).from(insightsPlanReview)
    .where(and(reviewsOf(ctx, view.id), eq(insightsPlanReview.on, input.on)));
  if (existing) invalid('duplicate');
  const followUp = await freeze(ctx, {
    ...metric.query, granularity: 'total', period: reviewPeriod(metric.query, input.on), compare: null, asKnownAt: null,
  }, { reason: 'Action Plan review' });
  const followUpMetric = singleMetric(followUp);
  if (!followUpMetric) invalid('baseline');
  const sameHeadcount = metric.query.metric === 'people.headcount';
  const baselineHeadcountId = sameHeadcount ? baseline.id : await headcountEvidence(ctx, metric.query, metric.cell.to);
  const followUpHeadcountId = sameHeadcount ? followUp.id : await headcountEvidence(ctx, followUpMetric.query, input.on);
  const current = await definition(ctx, { metric: finding.metric });
  const definitionChanged = current.version !== finding.definitionVersion ? 'yes' : 'no';
  const id = newId();
  await ctx.tx.insert(insightsPlanReview).values({
    id, organizationId: ctx.organization.id, planId: view.id, on: input.on, observation, judgement: input.judgement,
    followUpResultId: followUp.id, definitionChanged, baselineHeadcountId, followUpHeadcountId,
  });
  await recordAuditEvent(ctx, {
    action: 'insights.review.recorded', subject: { kind: actionPlanKind, id: view.id },
    changes: [{ table: insightsPlanReview, id, fields: [insightsPlanReview.on, insightsPlanReview.observation, insightsPlanReview.judgement, insightsPlanReview.followUpResultId, insightsPlanReview.definitionChanged, insightsPlanReview.baselineHeadcountId, insightsPlanReview.followUpHeadcountId] }],
  });
  return { id, followUpResultId: followUp.id };
});

async function findingView(ctx: OperationContext, planId: Id, manage: boolean) {
  const [finding] = await ctx.tx.select().from(insightsPlanFinding).where(byPlan(ctx, planId));
  if (!finding) throw new HuvelaError('not_found');
  const result = await readableResult(ctx, finding.baselineResultId);
  const metric = result && singleMetric(result);
  if (!metric) return null;
  const rows = await ctx.tx.select().from(insightsPlanReview).where(reviewsOf(ctx, planId)).orderBy(desc(insightsPlanReview.on));
  const reviews = [];
  for (const row of rows) {
    const followUpResult = await readableResult(ctx, row.followUpResultId);
    const followUp = followUpResult && singleMetric(followUpResult)?.cell;
    if (!followUp) continue;
    const before = metric.cell.value;
    const after = followUp.value;
    reviews.push({
      id: row.id, on: row.on, observation: row.observation, judgement: row.judgement, followUpResultId: row.followUpResultId, followUp,
      definitionChanged: row.definitionChanged === 'yes', populationChange: await populationChange(ctx, row.baselineHeadcountId, row.followUpHeadcountId),
      change: before === null || after === null ? null : Number((after - before).toFixed(6)),
    });
  }
  return {
    finding: finding.finding, hypothesis: finding.hypothesis,
    baselineResultId: finding.baselineResultId, baseline: metric.cell, scope: metric.query.scope,
    metric: metric.evaluation.explanation.metric, unit: metric.evaluation.explanation.formula.unit,
    reviewOn: finding.reviewOn, expectedEffect: finding.target === null ? null : { target: finding.target }, reviews, canRecord: manage,
  };
}

export const actionPlan = defineQuery('insights.actionPlan', async (ctx, { planId }: { planId: Id }) => {
  if (!ctx.can(VIEW)) throw new HuvelaError('no_permission');
  const view = await ownPlan(ctx, planId);
  return { plan: view, finding: view.access === 'summary' ? null : await findingView(ctx, planId, view.can.recordUpdate) };
});

export const actionPlanOverview = defineQuery('insights.actionPlanOverview', async (ctx, filter: PlansFilter) => {
  if (!ctx.can(VIEW)) throw new HuvelaError('no_permission');
  return plans(ctx, filter);
});

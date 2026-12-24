/**
 * Setting up and running a Compensation Review (ADR 0061).
 *
 * - `saveReview`: a draft with its dates, Legal Entities, components, eligibility, Guideline
 *   Matrix, signal source, funding, settings and planning hierarchy (budget units with a planner
 *   each). Only a draft is edited: launching freezes all of it.
 * - `previewPopulation`: who would be in the review and why, where each row would be planned and
 *   its proration, before launch. Only the people the viewer reaches are listed; the others are
 *   counted.
 * - `launchReview`: freezes the population (one participant per eligible relationship, with its
 *   baseline pay reading), funds one pool per budget unit and currency, opens a sheet per unit and
 *   issues the planners' area Grants. The launcher must reach every row with pay and may not be a
 *   planner of the review; every planner must have a Host User.
 * - `rebudget`: changes a pool's authorised amount, with a reason.
 * - `reassign`: gives a budget unit another planner (Grants re-issued) or moves a row to another
 *   budget unit, with a reason. Nothing moves by itself.
 * - `closeReview`: once every row landed, was excluded or has no change; ends the Grants.
 * - `cancelReview`: before any row landed; withdraws the Authorized Movements and ends the Grants.
 */
import { and, eq, inArray } from 'drizzle-orm';
import { accessContext, linkedPersonOf, linkedUserOf, scopesOf } from '../../../kernel/access';
import { recordAuditEvent } from '../../../kernel/audit';
import { type OperationContext, defineCommand, defineQuery } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import { publish } from '../../../kernel/outbox';
import { people } from '../../../kernel/people-port';
import { getLegalEntity } from '../../../kernel/structure';
import { LocalDate } from '../../../kernel/time';
import { withdrawAuthorized } from '../../people';
import { compare, format, minus, parse, plus, ZERO } from '../structures/domain/decimal';
import { reachedPay } from '../structures/reach';
import { annualise, fundPool, sumAmounts, targetContribution } from './domain/budget';
import { DEFAULT_ELIGIBILITY, type EligibilityReason, type EligibilityRules, eligibilityProblem } from './domain/eligibility';
import { COMPONENTS, type Component, EMPTY_MATRIX, type GuidelineMatrix, type SignalSource, guidelineFor, matrixProblem } from './domain/guidance';
import { type BudgetUnitNode, hierarchyProblem, placeParticipant } from './domain/hierarchy';
import { endReviewGrants, endUnitGrants, issueUnitGrants } from './grants';
import { LAUNCH, MANAGE, PLAN, actorOf, notFound, optionalText, refuse, requirePermission, requiredText, reviewToday } from './kinds';
import { baselinesOf, candidatesOf, nodesOf, protectedLeaveOf } from './population';
import { performanceSignal, reviewClosed, reviewLaunched } from './ports';
import {
  type ReviewFunding, type ReviewSettings, compensationReview, compensationReviewBudgetUnit, compensationReviewParticipant, compensationReviewPool,
  compensationReviewSheet,
} from './schema';
import {
  type ParticipantRow, type ReviewRow, budgetUnitsOf, findParticipant, findReview, participantSubject, participantsOf, requireState, reviewSubject, updateParticipant, updateReview,
} from './store';

const DEFAULT_SETTINGS: ReviewSettings = { overBudget: 'require_exception_stage', noChangeMessage: false };

export interface BudgetUnitInput {
  /** The unit's id: an existing one, or a new one the caller chose. */
  readonly id: Id;
  readonly parentId?: Id | null;
  readonly name: string;
  /** The organisational unit it plans (its rows are those of this unit and below). */
  readonly unitId?: Id | null;
  readonly plannerPersonId: Id;
}

export interface SaveReviewInput {
  /** The draft to revise (send its version); absent for a new one. */
  readonly id?: Id | null;
  readonly newId?: Id;
  readonly name: string;
  readonly periodFrom: LocalDate;
  readonly periodTo: LocalDate;
  readonly effectiveDate: LocalDate;
  readonly releaseDate: LocalDate;
  readonly legalEntityIds: readonly Id[];
  readonly components: readonly Component[];
  readonly eligibility?: Partial<EligibilityRules> | null;
  readonly matrix?: GuidelineMatrix | null;
  readonly signalSource?: SignalSource | null;
  readonly funding: ReviewFunding;
  readonly settings?: Partial<ReviewSettings> | null;
  readonly budgetUnits: readonly BudgetUnitInput[];
}

export interface ReviewSaved {
  readonly id: Id;
  readonly version: number;
  readonly state: ReviewRow['state'];
}

/** Refuses unless one of the viewer's Grants of `MANAGE` covers every Legal Entity. */
async function requireScope(ctx: OperationContext, legalEntityIds: readonly Id[]): Promise<void> {
  const scopes = (await scopesOf(ctx, { capability: MANAGE })).scopes;
  const covered = (id: Id) => scopes.some(scope => scope.legalEntityIds === null || scope.legalEntityIds.includes(id));
  if (!legalEntityIds.every(covered)) throw refuse('domain_rule_violated', 'scope_not_covered', ['legalEntityIds']);
}

function checkDates(input: SaveReviewInput): void {
  const periodFrom = LocalDate.parse(input.periodFrom);
  const periodTo = LocalDate.parse(input.periodTo);
  if (periodTo < periodFrom) throw refuse('invalid_input', 'period_order', ['periodTo']);
  if (LocalDate.parse(input.effectiveDate) < periodFrom) throw refuse('invalid_input', 'effective_before_period', ['effectiveDate']);
  if (LocalDate.parse(input.releaseDate) < periodFrom) throw refuse('invalid_input', 'release_before_period', ['releaseDate']);
}

function fundingOf(input: ReviewFunding, unitIds: ReadonlySet<Id>): ReviewFunding {
  if (input.method === 'sum_of_guideline_targets') return { method: input.method, percent: null, amounts: [] };
  if (input.method === 'percent_of_eligible_pay') {
    const percent = optionalText(input.percent);
    if (percent === null || !/^\d{1,3}(\.\d{1,4})?$/.test(percent)) throw refuse('invalid_input', 'funding_percent', ['funding', 'percent']);
    return { method: input.method, percent, amounts: [] };
  }
  for (const [index, item] of input.amounts.entries()) {
    if (!unitIds.has(item.budgetUnitId)) throw refuse('invalid_input', 'funding_unit', ['funding', 'amounts', String(index), 'budgetUnitId']);
    if (!/^[A-Z]{3}$/.test(item.currency)) throw refuse('invalid_input', 'funding_currency', ['funding', 'amounts', String(index), 'currency']);
    if (!/^\d+(\.\d{1,2})?$/.test(item.amount)) throw refuse('invalid_input', 'funding_amount', ['funding', 'amounts', String(index), 'amount']);
  }
  return { method: input.method, percent: null, amounts: input.amounts.map(item => ({ ...item })) };
}

/** Creates or revises a draft review with its planning hierarchy. */
export const saveReview = defineCommand('compensation.saveReview', async (ctx, input: SaveReviewInput): Promise<ReviewSaved> => {
  requirePermission(ctx, MANAGE);
  const existing = input.id ? await findReview(ctx, input.id, { lock: true }) : null;
  if (existing) {
    ctx.expectVersion(existing.version);
    requireState(existing, ['draft']);
  }
  const name = requiredText(input.name, 'name', 200);
  checkDates(input);
  const legalEntityIds = [...new Set(input.legalEntityIds)];
  if (legalEntityIds.length === 0) throw refuse('invalid_input', 'legal_entities_required', ['legalEntityIds']);
  for (const id of legalEntityIds) await getLegalEntity(ctx, { id });
  await requireScope(ctx, legalEntityIds);
  const components = COMPONENTS.filter(item => input.components.includes(item));
  if (components.length === 0) throw refuse('invalid_input', 'components_required', ['components']);
  const eligibility: EligibilityRules = { ...DEFAULT_ELIGIBILITY, ...(input.eligibility ?? {}) };
  const eligibilityIssue = eligibilityProblem(eligibility);
  if (eligibilityIssue) throw refuse('invalid_input', eligibilityIssue.rule, eligibilityIssue.field);
  const matrix = input.matrix ?? EMPTY_MATRIX;
  const matrixIssue = matrixProblem(matrix);
  if (matrixIssue) throw refuse('invalid_input', matrixIssue.rule, matrixIssue.field);
  const nodes: BudgetUnitNode[] = input.budgetUnits.map(unit => ({ id: unit.id, parentId: unit.parentId ?? null, unitId: unit.unitId ?? null, plannerPersonId: unit.plannerPersonId }));
  const hierarchyIssue = hierarchyProblem(nodes);
  if (hierarchyIssue) throw refuse('invalid_input', hierarchyIssue, ['budgetUnits']);
  const today = reviewToday(ctx);
  for (const [index, unit] of input.budgetUnits.entries()) {
    requiredText(unit.name, `budgetUnits.${index}.name`, 200);
    const relationships = await people(ctx).relationshipsOf(ctx, { personId: unit.plannerPersonId, on: today });
    if (relationships.length === 0) throw refuse('invalid_input', 'planner_not_in_force', ['budgetUnits', String(index), 'plannerPersonId']);
  }
  const funding = fundingOf(input.funding, new Set(nodes.map(node => node.id)));
  const values = {
    name,
    periodFrom: LocalDate.parse(input.periodFrom),
    periodTo: LocalDate.parse(input.periodTo),
    effectiveDate: LocalDate.parse(input.effectiveDate),
    releaseDate: LocalDate.parse(input.releaseDate),
    legalEntityIds,
    components,
    eligibility,
    matrix,
    signalSource: input.signalSource ?? 'none',
    funding,
    settings: { ...DEFAULT_SETTINGS, ...(input.settings ?? {}) },
  };
  let review: ReviewRow;
  if (existing) {
    review = await updateReview(ctx, existing, values);
  }
  else {
    const [created] = await ctx.tx.insert(compensationReview).values({ ...(input.newId ? { id: input.newId } : {}), organizationId: ctx.organization.id, ...values, state: 'draft' }).returning();
    review = created!;
  }
  const kept = new Set(nodes.map(node => node.id));
  const current = await budgetUnitsOf(ctx, review.id);
  const gone = current.filter(unit => !kept.has(unit.id)).map(unit => unit.id);
  if (gone.length > 0) {
    await ctx.tx.delete(compensationReviewBudgetUnit).where(and(eq(compensationReviewBudgetUnit.organizationId, ctx.organization.id), inArray(compensationReviewBudgetUnit.id, gone)));
  }
  const currentIds = new Set(current.map(unit => unit.id));
  for (const [index, unit] of input.budgetUnits.entries()) {
    const row = { reviewId: review.id, parentId: unit.parentId ?? null, name: unit.name.trim(), unitId: unit.unitId ?? null, plannerPersonId: unit.plannerPersonId, sort: index };
    if (currentIds.has(unit.id)) {
      await ctx.tx.update(compensationReviewBudgetUnit).set(row)
        .where(and(eq(compensationReviewBudgetUnit.organizationId, ctx.organization.id), eq(compensationReviewBudgetUnit.id, unit.id), eq(compensationReviewBudgetUnit.reviewId, review.id)));
    }
    else {
      await ctx.tx.insert(compensationReviewBudgetUnit).values({ id: unit.id, organizationId: ctx.organization.id, ...row });
    }
  }
  await recordAuditEvent(ctx, {
    action: existing ? 'compensation.review.revised' : 'compensation.review.created',
    subject: reviewSubject(review),
    changes: [
      { table: compensationReview, id: review.id, fields: [compensationReview.name, compensationReview.effectiveDate, compensationReview.eligibility, compensationReview.matrix, compensationReview.funding] },
      ...input.budgetUnits.map(unit => ({ table: compensationReviewBudgetUnit, id: unit.id, fields: [compensationReviewBudgetUnit.name, compensationReviewBudgetUnit.plannerPersonId] })),
    ],
  });
  return { id: review.id, version: review.version, state: review.state };
});

export interface PreviewRow {
  readonly relationshipId: Id;
  readonly personId: Id;
  readonly name: string;
  readonly legalEntityId: Id;
  readonly eligible: boolean;
  readonly reasons: readonly EligibilityReason[];
  readonly note: string | null;
  readonly budgetUnitId: Id | null;
  readonly routedUpward: boolean;
  readonly plannedByCompensation: boolean;
  readonly proration: string;
}

export interface PopulationPreview {
  readonly rows: readonly PreviewRow[];
  readonly eligible: number;
  /** Relationships of the review's Legal Entities the viewer does not reach: counted, never named. */
  readonly hidden: number;
}

/** Who would be in the review and why, with where each row would be planned. */
export const previewPopulation = defineQuery('compensation.previewPopulation', async (ctx, input: { id: Id }): Promise<PopulationPreview> => {
  requirePermission(ctx, MANAGE);
  const review = await findReview(ctx, input.id);
  await requireScope(ctx, review.legalEntityIds);
  const units = await budgetUnitsOf(ctx, review.id);
  const candidates = await candidatesOf(ctx, review, units, reviewToday(ctx));
  const reached = await reachedPay(ctx, { capability: MANAGE, subjects: candidates, describe: { review: review.id } });
  const shown = candidates.filter(candidate => reached.has(candidate.relationshipId));
  const names = await people(ctx).displayNames(ctx, { personIds: [...new Set(shown.map(row => row.personId))], purpose: 'sort' });
  const rows = shown.map(candidate => ({
    relationshipId: candidate.relationshipId,
    personId: candidate.personId,
    name: names.get(candidate.personId) ?? '',
    legalEntityId: candidate.legalEntityId,
    eligible: candidate.answer.eligible,
    reasons: candidate.answer.reasons,
    note: candidate.answer.note,
    budgetUnitId: candidate.placement?.budgetUnitId ?? null,
    routedUpward: candidate.placement?.routedUpward ?? false,
    plannedByCompensation: candidate.placement?.plannedByCompensation ?? false,
    proration: candidate.proration,
  })).sort((a, b) => a.name.localeCompare(b.name));
  return { rows, eligible: rows.filter(row => row.eligible).length, hidden: candidates.length - shown.length };
});

/** Freezes the population, funds the pools, opens the sheets and issues the planners' Grants. Send its version. */
export const launchReview = defineCommand('compensation.launchReview', async (ctx, input: { id: Id }): Promise<ReviewSaved> => {
  requirePermission(ctx, LAUNCH);
  const review = await findReview(ctx, input.id, { lock: true });
  ctx.expectVersion(review.version);
  requireState(review, ['draft']);
  await requireScope(ctx, review.legalEntityIds);
  const today = reviewToday(ctx);
  const units = await budgetUnitsOf(ctx, review.id);
  const hierarchyIssue = hierarchyProblem(nodesOf(units));
  if (hierarchyIssue) throw refuse('domain_rule_violated', hierarchyIssue, ['budgetUnits']);
  const launcher = await linkedPersonOf(ctx);
  if (launcher !== null && units.some(unit => unit.plannerPersonId === launcher)) throw refuse('domain_rule_violated', 'launcher_is_planner', ['budgetUnits']);
  for (const unit of units) {
    if ((await linkedUserOf(ctx, unit.plannerPersonId)) === null) throw refuse('domain_rule_violated', 'planner_not_linked', ['budgetUnits'], { unit: unit.name });
  }
  const eligible = (await candidatesOf(ctx, review, units, today)).filter(candidate => candidate.answer.eligible && candidate.placement !== null);
  if (eligible.length === 0) throw refuse('domain_rule_violated', 'population_empty', null);
  const reached = await reachedPay(ctx, { capability: LAUNCH, subjects: eligible, describe: { review: review.id } });
  const uncovered = eligible.filter(candidate => reached.get(candidate.relationshipId)?.pay !== true).length;
  if (uncovered > 0) throw refuse('domain_rule_violated', 'population_not_covered', null, { count: String(uncovered) });
  // A relationship is in one open review per component.
  const open = await ctx.tx.select({ id: compensationReview.id, components: compensationReview.components }).from(compensationReview)
    .where(and(eq(compensationReview.organizationId, ctx.organization.id), inArray(compensationReview.state, ['planning', 'calibration', 'in_approval', 'approved'])));
  const overlapping = open.filter(other => other.id !== review.id && other.components.some(item => review.components.includes(item))).map(other => other.id);
  if (overlapping.length > 0) {
    const taken = await ctx.tx.select({ relationshipId: compensationReviewParticipant.relationshipId }).from(compensationReviewParticipant)
      .where(and(
        eq(compensationReviewParticipant.organizationId, ctx.organization.id),
        inArray(compensationReviewParticipant.reviewId, overlapping),
        eq(compensationReviewParticipant.state, 'included'),
        inArray(compensationReviewParticipant.relationshipId, eligible.map(candidate => candidate.relationshipId)),
      ));
    if (taken.length > 0) throw refuse('domain_rule_violated', 'in_another_review', null, { count: String(taken.length) });
  }
  const baselines = await baselinesOf(ctx, eligible, today);
  const leave = await protectedLeaveOf(ctx, review, eligible.map(candidate => candidate.relationshipId));

  const participants: ParticipantRow[] = [];
  for (const candidate of eligible) {
    const baseline = baselines.get(candidate.relationshipId)!;
    const [row] = await ctx.tx.insert(compensationReviewParticipant).values({
      organizationId: ctx.organization.id,
      reviewId: review.id,
      relationshipId: candidate.relationshipId,
      personId: candidate.personId,
      legalEntityId: candidate.legalEntityId,
      budgetUnitId: candidate.placement!.budgetUnitId,
      routedUpward: candidate.placement!.routedUpward,
      plannedByCompensation: candidate.placement!.plannedByCompensation,
      currency: baseline.currency,
      baseline,
      proration: candidate.proration,
      protectedLeave: leave.get(candidate.relationshipId) ?? null,
    }).returning();
    participants.push(row!);
  }

  // One pool per budget unit and currency of its own rows (and of the amounts given).
  const pools = new Map<string, { budgetUnitId: Id; currency: string; pay: string[]; targets: string[] }>();
  const signal = performanceSignal();
  const performance = review.funding.method === 'sum_of_guideline_targets' && review.signalSource === 'performance' && signal.status === 'supported'
    ? await signal.port.releasedResults(ctx, { relationshipIds: participants.map(row => row.relationshipId), asOf: review.periodTo })
    : undefined;
  for (const row of participants) {
    if (row.currency === null) continue;
    const key = `${row.budgetUnitId}:${row.currency}`;
    const pool = pools.get(key) ?? { budgetUnitId: row.budgetUnitId, currency: row.currency, pay: [], targets: [] };
    const annual = row.baseline.amount && row.baseline.payUnit ? annualise(row.baseline.amount, row.baseline.payUnit) : null;
    if (annual !== null) {
      pool.pay.push(annual);
      if (review.funding.method === 'sum_of_guideline_targets') {
        const result = performance?.get(row.relationshipId);
        const guideline = guidelineFor(review.matrix, { band: result?.band.code ?? null, rangePosition: row.baseline.rangePosition, proration: row.proration });
        if (guideline.cell) pool.targets.push(targetContribution(annual, guideline.cell.target, row.proration));
        if (result && signal.status === 'supported') {
          await signal.port.recordUse(ctx, { resultVersionId: result.resultVersionId, purpose: 'pay_review', reference: { kind: 'compensation_review_participant', id: row.id } });
        }
      }
    }
    pools.set(key, pool);
  }
  for (const item of review.funding.amounts) {
    const key = `${item.budgetUnitId}:${item.currency}`;
    if (!pools.has(key)) pools.set(key, { budgetUnitId: item.budgetUnitId, currency: item.currency, pay: [], targets: [] });
  }
  // Ancestors can receive and redistribute funds even if they have no participant of that currency.
  const parents = new Map(units.map(unit => [unit.id, unit.parentId]));
  for (const { budgetUnitId, currency } of [...pools.values()]) {
    for (let parent = parents.get(budgetUnitId); parent; parent = parents.get(parent)) {
      const key = `${parent}:${currency}`;
      if (!pools.has(key)) pools.set(key, { budgetUnitId: parent, currency, pay: [], targets: [] });
    }
  }
  const poolIds: Id[] = [];
  const sheetIds: Id[] = [];
  for (const pool of pools.values()) {
    const amount = review.funding.amounts.find(item => item.budgetUnitId === pool.budgetUnitId && item.currency === pool.currency)?.amount ?? '0';
    const authorised = fundPool({ method: review.funding.method, percent: review.funding.percent, amount, eligibleAnnualPay: pool.pay, guidelineTargets: pool.targets });
    const [inserted] = await ctx.tx.insert(compensationReviewPool).values({
      organizationId: ctx.organization.id,
      reviewId: review.id,
      budgetUnitId: pool.budgetUnitId,
      currency: pool.currency,
      method: review.funding.method,
      authorised,
      fundedFrom: review.funding.method === 'percent_of_eligible_pay' ? sumAmounts(pool.pay) : authorised,
    }).returning({ id: compensationReviewPool.id });
    poolIds.push(inserted!.id);
  }
  for (const unit of units) {
    const [sheet] = await ctx.tx.insert(compensationReviewSheet).values({ organizationId: ctx.organization.id, reviewId: review.id, budgetUnitId: unit.id }).returning({ id: compensationReviewSheet.id });
    sheetIds.push(sheet!.id);
    await issueUnitGrants(ctx, review, unit, units, participants);
  }
  const launched = await updateReview(ctx, review, { state: 'planning', launchedBy: actorOf(ctx), launchedAt: ctx.clock.now() });
  await publish(ctx, reviewLaunched, { subject: reviewSubject(review), data: { reviewId: review.id } });
  await recordAuditEvent(ctx, {
    action: 'compensation.review.launched',
    subject: reviewSubject(review),
    changes: [
      { table: compensationReview, id: review.id, fields: [{ column: compensationReview.state, from: 'draft', to: 'planning' }] },
      ...participants.map(row => ({ table: compensationReviewParticipant, id: row.id, fields: [compensationReviewParticipant.budgetUnitId, compensationReviewParticipant.baseline] })),
      ...poolIds.map(id => ({ table: compensationReviewPool, id, fields: [compensationReviewPool.authorised] })),
      ...sheetIds.map(id => ({ table: compensationReviewSheet, id, fields: [compensationReviewSheet.state] })),
    ],
  });
  return { id: launched.id, version: launched.version, state: launched.state };
});

/** Changes a pool's authorised amount after launch, with a reason. Send the pool's version. */
export const rebudget = defineCommand('compensation.rebudget', async (ctx, input: { poolId: Id; authorised: string; reason: string }): Promise<{ readonly poolId: Id; readonly version: number }> => {
  requirePermission(ctx, LAUNCH);
  const reason = requiredText(input.reason, 'reason', 500);
  if (!/^\d+(\.\d{1,2})?$/.test(input.authorised?.trim() ?? '')) throw refuse('invalid_input', 'funding_amount', ['authorised']);
  const [pool] = await ctx.tx.select().from(compensationReviewPool)
    .where(and(eq(compensationReviewPool.organizationId, ctx.organization.id), eq(compensationReviewPool.id, input.poolId)))
    .for('update');
  if (!pool) throw notFound('compensation_review_pool');
  ctx.expectVersion(pool.version);
  const review = await findReview(ctx, pool.reviewId);
  requireState(review, ['planning', 'calibration']);
  await requireScope(ctx, review.legalEntityIds);
  const [updated] = await ctx.tx.update(compensationReviewPool)
    .set({ authorised: input.authorised.trim(), version: pool.version + 1 })
    .where(and(eq(compensationReviewPool.organizationId, ctx.organization.id), eq(compensationReviewPool.id, pool.id)))
    .returning();
  await recordAuditEvent(ctx, {
    action: 'compensation.review.rebudgeted',
    subject: reviewSubject(review),
    reason,
    changes: [{ table: compensationReviewPool, id: pool.id, fields: [compensationReviewPool.authorised] }],
  });
  return { poolId: pool.id, version: updated!.version };
});

export interface SplitBudgetInput {
  readonly poolId: Id;
  readonly holdback: string;
  readonly children: readonly { readonly budgetUnitId: Id; readonly authorised: string; readonly expectedVersion: number | null }[];
  readonly reason: string;
}

/** Re-splits a pool and the selected direct child allocations, without changing the currency total. */
export const splitBudget = defineCommand('compensation.splitReviewBudget', async (ctx, input: SplitBudgetInput): Promise<{ poolId: Id; version: number }> => {
  requirePermission(ctx, PLAN);
  const reason = requiredText(input.reason, 'reason', 500);
  const money = (value: string) => {
    if (!/^\d{1,15}(\.\d{1,2})?$/.test(value)) throw refuse('invalid_input', 'funding_amount', null);
    return parse(value);
  };
  const table = compensationReviewPool;
  const [initial] = await ctx.tx.select().from(table).where(and(eq(table.organizationId, ctx.organization.id), eq(table.id, input.poolId)));
  if (!initial) throw notFound('compensation_review_pool');
  const review = await findReview(ctx, initial.reviewId, { lock: true });
  requireState(review, ['planning', 'calibration']);
  const units = await budgetUnitsOf(ctx, review.id);
  const owner = await linkedPersonOf(ctx);
  if (!owner || units.find(unit => unit.id === initial.budgetUnitId)?.plannerPersonId !== owner) throw notFound('compensation_review_pool');
  const now = ctx.clock.now();
  const access = await accessContext(ctx);
  if (!ctx.can('huvela.compensation_planning.read') || !access.grants.some(grant => grant.capabilities.includes(PLAN)
    && grant.dataClasses.includes('compensation_planning') && grant.resource?.id === review.id
    && grant.endedAt === null && grant.startsAt <= now && (grant.endsAt === null || now < grant.endsAt))) throw notFound('compensation_review_pool');
  const pools = await ctx.tx.select().from(table).where(and(eq(table.organizationId, ctx.organization.id), eq(table.reviewId, review.id), eq(table.currency, initial.currency)))
    .orderBy(table.id).for('update');
  const pool = pools.find(item => item.id === initial.id)!;
  ctx.expectVersion(pool.version);
  const holdback = money(input.holdback);
  let remaining = minus(plus(parse(pool.authorised), parse(pool.holdback)), holdback);
  const seen = new Set<Id>();
  const allocations = input.children.map((child) => {
    if (seen.has(child.budgetUnitId) || !units.some(unit => unit.id === child.budgetUnitId && unit.parentId === pool.budgetUnitId)) {
      throw refuse('invalid_input', 'budget_child', ['children']);
    }
    seen.add(child.budgetUnitId);
    const current = pools.find(item => item.budgetUnitId === child.budgetUnitId);
    if ((current?.version ?? null) !== child.expectedVersion) throw refuse('domain_rule_violated', 'budget_child_version', ['children']);
    const next = money(child.authorised);
    remaining = minus(plus(remaining, parse(current?.authorised ?? '0')), next);
    return { child, current, authorised: format(next, 2) };
  });
  if (compare(remaining, ZERO) < 0) throw refuse('domain_rule_violated', 'budget_split_exceeded', ['children']);
  const save = async (id: Id, authorised: string, held: string, version: number) => ctx.tx.update(table)
    .set({ authorised, holdback: held, version: version + 1 }).where(and(eq(table.organizationId, ctx.organization.id), eq(table.id, id)));
  const authorised = format(remaining, 2);
  const held = format(holdback, 2);
  await save(pool.id, authorised, held, pool.version);
  const changes = [{ table, id: pool.id, fields: [table.authorised, table.holdback] }];
  for (const allocation of allocations) {
    const { child, current, authorised } = allocation;
    let id: Id;
    if (current) {
      await save(current.id, authorised, current.holdback, current.version);
      id = current.id;
    }
    else {
      const [created] = await ctx.tx.insert(table).values({ organizationId: ctx.organization.id, reviewId: review.id, budgetUnitId: child.budgetUnitId, currency: pool.currency, method: pool.method, authorised, fundedFrom: '0.00' }).returning({ id: table.id });
      id = created!.id;
    }
    changes.push({ table, id, fields: [table.authorised] });
  }
  await recordAuditEvent(ctx, { action: 'compensation.review.budget_split', subject: reviewSubject(review), reason, changes });
  return { poolId: pool.id, version: pool.version + 1 };
});

export type ReassignInput
  = | { readonly reviewId: Id; readonly budgetUnitId: Id; readonly plannerPersonId: Id; readonly reason: string }
    | { readonly reviewId: Id; readonly participantId: Id; readonly budgetUnitId: Id; readonly reason: string };

/**
 * An audited reassignment: a budget unit gets another planner (the new planner's Grants are issued,
 * the old planner's end when they plan nothing else, and the new planner's own rows move upward),
 * or one row moves to another budget unit. Send the review's version.
 */
export const reassign = defineCommand('compensation.reassign', async (ctx, input: ReassignInput): Promise<ReviewSaved> => {
  requirePermission(ctx, LAUNCH);
  const reason = requiredText(input.reason, 'reason', 500);
  const review = await findReview(ctx, input.reviewId, { lock: true });
  ctx.expectVersion(review.version);
  requireState(review, ['planning', 'calibration']);
  await requireScope(ctx, review.legalEntityIds);
  const units = await budgetUnitsOf(ctx, review.id);
  const target = units.find(unit => unit.id === input.budgetUnitId);
  if (!target) throw notFound('compensation_review_budget_unit');
  const participants = await participantsOf(ctx, review.id, { lock: true });

  if ('participantId' in input) {
    const row = await findParticipant(ctx, input.participantId, { lock: true });
    if (row.reviewId !== review.id) throw notFound('compensation_review_participant');
    if (target.plannerPersonId === row.personId) throw refuse('domain_rule_violated', 'own_row', ['budgetUnitId']);
    if (row.landing !== 'pending') throw refuse('domain_rule_violated', 'row_decided', ['participantId']);
    const moved = await updateParticipant(ctx, row, { budgetUnitId: target.id, routedUpward: false, plannedByCompensation: false });
    const after = participants.map(item => (item.id === moved.id ? moved : item));
    for (const unit of units) await issueUnitGrants(ctx, review, unit, units, after);
    await recordAuditEvent(ctx, {
      action: 'compensation.review.row_reassigned',
      subject: participantSubject(row),
      reason,
      changes: [{ table: compensationReviewParticipant, id: row.id, fields: [{ column: compensationReviewParticipant.budgetUnitId, from: row.budgetUnitId, to: target.id }] }],
    });
  }
  else {
    if (target.plannerPersonId === input.plannerPersonId) throw refuse('invalid_input', 'same_planner', ['plannerPersonId']);
    if ((await linkedUserOf(ctx, input.plannerPersonId)) === null) throw refuse('domain_rule_violated', 'planner_not_linked', ['plannerPersonId'], { unit: target.name });
    const launcher = await linkedPersonOf(ctx);
    if (launcher === input.plannerPersonId) throw refuse('domain_rule_violated', 'launcher_is_planner', ['plannerPersonId']);
    const [changed] = await ctx.tx.update(compensationReviewBudgetUnit)
      .set({ plannerPersonId: input.plannerPersonId, version: target.version + 1 })
      .where(and(eq(compensationReviewBudgetUnit.organizationId, ctx.organization.id), eq(compensationReviewBudgetUnit.id, target.id)))
      .returning();
    const nextUnits = units.map(unit => (unit.id === target.id ? changed! : unit));
    // The new planner's own rows in the unit move upward (nobody plans their own row).
    let after = participants;
    for (const row of participants.filter(item => item.budgetUnitId === target.id && item.personId === input.plannerPersonId)) {
      const placement = placeParticipant(nodesOf(nextUnits), { personId: row.personId, unitLine: target.unitId ? [target.unitId] : [] });
      if (!placement) continue;
      const moved = await updateParticipant(ctx, row, { budgetUnitId: placement.budgetUnitId, routedUpward: placement.routedUpward, plannedByCompensation: placement.plannedByCompensation });
      after = after.map(item => (item.id === moved.id ? moved : item));
    }
    await endUnitGrants(ctx, target, nextUnits, reason);
    await issueUnitGrants(ctx, review, { ...changed!, grantIds: [] }, nextUnits, after);
    await recordAuditEvent(ctx, {
      action: 'compensation.review.planner_reassigned',
      subject: reviewSubject(review),
      reason,
      changes: [{ table: compensationReviewBudgetUnit, id: target.id, fields: [{ column: compensationReviewBudgetUnit.plannerPersonId, from: target.plannerPersonId, to: input.plannerPersonId }] }],
    });
  }
  const updated = await updateReview(ctx, review, {});
  return { id: updated.id, version: updated.version, state: updated.state };
});

const SETTLED = ['landed', 'excluded', 'unchanged'] as const;

/** Closes an approved review once every row is settled, and ends the planners' Grants. Send its version. */
export const closeReview = defineCommand('compensation.closeReview', async (ctx, input: { id: Id }): Promise<ReviewSaved> => {
  requirePermission(ctx, LAUNCH);
  const review = await findReview(ctx, input.id, { lock: true });
  ctx.expectVersion(review.version);
  requireState(review, ['approved']);
  const participants = await participantsOf(ctx, review.id);
  const open = participants.filter(row => row.state === 'included' && !(SETTLED as readonly string[]).includes(row.landing)).length;
  if (open > 0) throw refuse('domain_rule_violated', 'rows_not_settled', null, { count: String(open) });
  await endReviewGrants(ctx, review, `${review.name}: closed`);
  const closed = await updateReview(ctx, review, { state: 'closed', closedAt: ctx.clock.now() });
  await publish(ctx, reviewClosed, { subject: reviewSubject(review), data: { reviewId: review.id, outcome: 'closed' } });
  await recordAuditEvent(ctx, {
    action: 'compensation.review.closed',
    subject: reviewSubject(review),
    changes: [{ table: compensationReview, id: review.id, fields: [{ column: compensationReview.state, from: review.state, to: 'closed' }] }],
  });
  return { id: closed.id, version: closed.version, state: closed.state };
});

/** Cancels a review before any row landed: its Authorized Movements are withdrawn and its Grants end. Send its version. */
export const cancelReview = defineCommand('compensation.cancelReview', async (ctx, input: { id: Id; reason: string }): Promise<ReviewSaved> => {
  requirePermission(ctx, LAUNCH);
  const reason = requiredText(input.reason, 'reason', 500);
  const review = await findReview(ctx, input.id, { lock: true });
  ctx.expectVersion(review.version);
  requireState(review, ['draft', 'planning', 'calibration', 'in_approval', 'approved']);
  const participants = await participantsOf(ctx, review.id, { lock: true });
  if (participants.some(row => row.landing === 'landed' || row.landing === 'awaiting_acceptance')) throw refuse('domain_rule_violated', 'rows_landed', null);
  for (const row of participants) {
    if (row.movementId && row.landing === 'ready') await withdrawAuthorized(ctx, { movementId: row.movementId, reason });
  }
  await endReviewGrants(ctx, review, reason);
  const cancelled = await updateReview(ctx, review, { state: 'cancelled', closedAt: ctx.clock.now(), closeReason: reason });
  await publish(ctx, reviewClosed, { subject: reviewSubject(review), data: { reviewId: review.id, outcome: 'cancelled' } });
  await recordAuditEvent(ctx, {
    action: 'compensation.review.cancelled',
    subject: reviewSubject(review),
    reason,
    changes: [{ table: compensationReview, id: review.id, fields: [{ column: compensationReview.state, from: review.state, to: 'cancelled' }] }],
  });
  return { id: cancelled.id, version: cancelled.version, state: cancelled.state };
});

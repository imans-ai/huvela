import { and, eq, gt, gte, inArray, isNull, lte, or } from 'drizzle-orm';
import { type OperationContext, defineQuery } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import type { LocalDate } from '../../../kernel/time';
import { type CycleRow, cycleToday } from '../cycles/cycles';
import { refuse } from '../cycles/kinds';
import { goalsCycle } from '../cycles/schema';
import { openInitiativesOf } from '../plans/follow-up';
import { goalsContributor, goalsGoal } from '../plans/schema';
import { type VisibleGoal, visibleGoals } from '../plans/visibility';
import { goalMeasures } from '../updates/measures';
import { type ResultEvidence, captureEvidence, latestResults } from './evidence';
import { resultWatch } from './streams';

export type ResultSubject = { readonly relationshipId: Id } | { readonly unitId: Id } | 'organization';
export type ResultsInput = { readonly subject: ResultSubject; readonly allowProvisional?: boolean; readonly detail?: 'summary' | 'full' } & (
  { readonly cycleId: Id; readonly period?: never } | { readonly period: { readonly from: LocalDate; readonly to: LocalDate }; readonly cycleId?: never }
);

export interface ResultView extends Omit<ResultEvidence, 'assessment' | 'rawAttainment' | 'reopenedReason'> {
  readonly id: Id;
  readonly ref: Id;
  readonly goalId: Id;
  readonly version: number;
  readonly final: boolean;
  readonly status: 'final' | 'provisional';
  readonly title: string;
  readonly ambition: ResultEvidence['definition']['ambition'];
  readonly weight: number | null;
  readonly attainment: number | null;
  readonly contested: boolean;
  readonly watch: ReturnType<typeof resultWatch>;
  readonly assessment?: ResultEvidence['assessment'];
}

/** Involvement and the colleague projection never release an individual's assessment. */
export function personHandOver(goal: VisibleGoal) {
  return goal.view === 'full' && goal.readers.some(reader =>
    reader === 'owner' || reader === 'chain' || reader === 'steward' || reader === 'confidential_holder');
}

function overallFor(goals: readonly ResultView[]) {
  const measured = goals.filter(goal => goal.attainment !== null && goal.weight !== null);
  const measuredWeight = measured.reduce((sum, goal) => sum + (goal.weight ?? 0), 0);
  return {
    value: measuredWeight === 0 ? null : measured.reduce((sum, goal) => sum + (goal.weight ?? 0) * (goal.attainment ?? 0), 0) / measuredWeight,
    measuredWeight,
    complete: Math.abs(1 - measuredWeight) < 1e-9 && measured.every(goal => goal.progress.coverage === 1),
  };
}

/** Results inform a human decision. Only final results may be locked; a null attainment is not zero. */
export const resultsFor = defineQuery('goals.resultsFor', async (ctx, input: ResultsInput) => {
  const { subject, period } = input;
  if (period && period.from > period.to) throw refuse('invalid_input', 'invalid_result_period');
  const cycles = await ctx.tx.select().from(goalsCycle).where(and(
    eq(goalsCycle.organizationId, ctx.organization.id),
    period ? and(lte(goalsCycle.startsOn, period.to), gte(goalsCycle.endsOn, period.from)) : eq(goalsCycle.id, input.cycleId!),
  )).orderBy(goalsCycle.startsOn, goalsCycle.id);
  const cycleIds = cycles.map(cycle => cycle.id);
  if (cycleIds.length === 0) return [];
  const relationshipId = subject !== 'organization' && 'relationshipId' in subject ? subject.relationshipId : null;
  const owned = subject === 'organization'
    ? eq(goalsGoal.ownerKind, 'organization')
    : 'relationshipId' in subject
      ? eq(goalsGoal.ownerRelationshipId, subject.relationshipId)
      : eq(goalsGoal.ownerUnitId, subject.unitId);
  const targetRows = await ctx.tx.select({ id: goalsGoal.id }).from(goalsGoal).where(and(
    eq(goalsGoal.organizationId, ctx.organization.id), inArray(goalsGoal.cycleId, cycleIds), inArray(goalsGoal.state, ['active', 'closed']), owned,
  ));
  const targets = (await visibleGoals(ctx, { kind: 'goals', goalIds: targetRows.map(row => row.id) }, { logAllClasses: true }))
    .filter(goal => relationshipId ? personHandOver(goal) : goal.view === 'full');
  if (relationshipId && targets.length === 0) return [];
  const current = await latestResults(ctx, targets.map(({ row }) => row.id));
  const result = [];
  for (const cycle of cycles) {
    if (cycle.state !== 'closed' && !input.allowProvisional) continue;
    const goals: ResultView[] = [];
    for (const visible of targets) {
      const goal = visible.row;
      if (goal.cycleId !== cycle.id) continue;
      const stored = current.get(goal.id);
      const final = stored?.sealed ?? false;
      if (!final && !input.allowProvisional) continue;
      const evidence = goal.state === 'closed' && stored
        ? stored.evidence
        : await captureEvidence(ctx, goal, cycle, { assessment: stored?.evidence.assessment });
      const { assessment, rawAttainment, reopenedReason: _reason, ...summary } = evidence;
      const id = stored?.id ?? goal.id;
      const canReadNarrative = relationshipId || visible.readers.some(reader => reader === 'accountable' || reader === 'chain' || reader === 'steward' || reader === 'confidential_holder');
      goals.push({
        ...summary, id, ref: id, goalId: goal.id, version: stored?.number ?? goal.version, final, status: final ? 'final' : 'provisional',
        title: evidence.definition.title,
        ambition: evidence.definition.ambition,
        weight: cycle.settings.goalWeights && evidence.definition.weight !== null ? Number(evidence.definition.weight) : null,
        attainment: evidence.closure === 'administrative' ? null : rawAttainment,
        contested: assessment.response !== null,
        watch: resultWatch(goal),
        ...(input.detail === 'full' && canReadNarrative ? { assessment } : {}),
      });
    }
    if (goals.length === 0) continue;
    result.push({
      cycle: { id: cycle.id, name: cycle.name, startsOn: cycle.startsOn, endsOn: cycle.endsOn, state: cycle.state },
      goals,
      context: relationshipId ? await contextFor(ctx, cycle, relationshipId) : [],
      ...(cycle.settings.goalWeights ? { overall: overallFor(goals) } : {}),
    });
  }
  return result;
});

async function contextFor(ctx: OperationContext, cycle: CycleRow, relationshipId: Id) {
  const on = cycleToday(ctx, cycle);
  const memberships = ctx.tx.select({ goalId: goalsContributor.goalId }).from(goalsContributor).where(and(
    eq(goalsContributor.organizationId, ctx.organization.id), eq(goalsContributor.relationshipId, relationshipId),
    lte(goalsContributor.validFrom, on), or(gt(goalsContributor.validTo, on), isNull(goalsContributor.validTo)),
  ));
  const ids = await ctx.tx.select({ id: goalsGoal.id }).from(goalsGoal).where(and(
    eq(goalsGoal.organizationId, ctx.organization.id), eq(goalsGoal.cycleId, cycle.id), inArray(goalsGoal.ownerKind, ['org_unit', 'organization']),
    inArray(goalsGoal.state, ['active', 'closed']), or(eq(goalsGoal.accountableRelationshipId, relationshipId), inArray(goalsGoal.id, memberships)),
  ));
  return (await visibleGoals(ctx, { kind: 'goals', goalIds: ids.map(row => row.id) })).map(({ row }) => ({
    goalId: row.id, title: row.title, ambition: row.ambition, weight: null, attainment: null,
  }));
}

/** Current conversation view; `asOf` is the comparison date for activity since the last conversation. */
export const briefFor = defineQuery('goals.briefFor', async (ctx, input: { relationshipId: Id; asOf: LocalDate }) => {
  const ids = await ctx.tx.select({ id: goalsGoal.id }).from(goalsGoal).where(and(
    eq(goalsGoal.organizationId, ctx.organization.id), eq(goalsGoal.ownerRelationshipId, input.relationshipId), eq(goalsGoal.state, 'active'),
  ));
  const active = (await visibleGoals(ctx, { kind: 'goals', goalIds: ids.map(row => row.id) }, { logAllClasses: true })).filter(personHandOver).map(({ row }) => row);
  const cycleIds = [...new Set(active.map(goal => goal.cycleId))];
  if (cycleIds.length === 0) return [];
  const cycles = new Map((await ctx.tx.select().from(goalsCycle).where(and(
    eq(goalsCycle.organizationId, ctx.organization.id), inArray(goalsCycle.id, cycleIds),
  ))).map(row => [row.id, row]));
  const measures = await goalMeasures(ctx, active, cycles);
  return Promise.all(active.map(async (goal) => {
    const cycle = cycles.get(goal.cycleId)!;
    const evidence = await captureEvidence(ctx, goal, cycle);
    const measure = measures.get(goal.id);
    const lastUpdateOn = measure?.lastUpdateOn ?? null;
    return {
      goalId: goal.id, cycleId: cycle.id, title: goal.title, ambition: goal.ambition,
      weight: cycle.settings.goalWeights && goal.weight !== null ? Number(goal.weight) : null,
      status: measure?.status ?? 'not_reported', stale: measure?.stale ?? false,
      progress: evidence.progress, lastUpdateOn,
      changed: {
        activated: goal.activatedOn !== null && goal.activatedOn > input.asOf,
        updated: lastUpdateOn !== null && lastUpdateOn > input.asOf,
        revisions: evidence.revisions.filter(revision => revision.effectiveOn > input.asOf),
      },
      openInitiatives: await openInitiativesOf(ctx, goal.id),
    };
  }));
});

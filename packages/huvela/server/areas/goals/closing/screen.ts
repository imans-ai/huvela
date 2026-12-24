import { and, eq, inArray } from 'drizzle-orm';
import { accessContext } from '../../../kernel/access';
import { HuvelaError } from '../../../kernel/errors';
import { defineQuery } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import { isWatched } from '../../../kernel/periods';
import { cycleToday, requireCycle } from '../cycles/cycles';
import { notFound } from '../cycles/kinds';
import { openInitiativesOf } from '../plans/follow-up';
import { goalsGoal, goalsPlan } from '../plans/schema';
import { visibleGoals } from '../plans/visibility';
import { mayReopen, requireCycleSteward } from './commands';
import { latestResults, reviewerOf } from './evidence';
import { personHandOver } from './reads';
import { cycleInterval, resultWatch } from './streams';

export const assessmentFor = defineQuery('goals.assessmentFor', async (ctx, input: { goalId: Id }) => {
  const [visible] = await visibleGoals(ctx, { kind: 'goal', goalId: input.goalId }, { logAllClasses: true });
  if (!visible || visible.view !== 'full') throw notFound('goal');
  const { row, readers } = visible;
  const cycle = await requireCycle(ctx, row.cycleId);
  const viewer = await accessContext(ctx);
  const owner = row.ownerRelationshipId ?? row.accountableRelationshipId;
  const reviewer = await reviewerOf(ctx, row, cycle, cycleToday(ctx, cycle));
  const owns = owner !== null && viewer.relationshipIds.includes(owner);
  const assesses = reviewer !== null && reviewer !== owner && viewer.relationshipIds.includes(reviewer);
  const allowed = row.ownerRelationshipId
    ? personHandOver(visible)
    : owns || assesses
      || readers.some(reader => reader === 'steward' || reader === 'confidential_holder');
  if (!allowed) throw notFound('goal');
  const result = (await latestResults(ctx, [row.id])).get(row.id);
  const evidence = result?.evidence;
  const reopened = cycle.state === 'closed' && result?.sealed === true && await mayReopen(ctx, row).catch((error: unknown) => {
    if (error instanceof HuvelaError && (error.code === 'no_access' || error.code === 'no_permission')) return false;
    throw error;
  });
  return {
    version: row.version,
    openInitiatives: row.state === 'active' ? await openInitiativesOf(ctx, row.id) : [],
    selfCloses: cycle.settings.secondAssessment === 'optional' || !reviewer || reviewer === owner,
    result: result
      ? {
          version: result.number, final: result.sealed, outcome: result.evidence.outcome, closure: result.evidence.closure,
          assessment: result.evidence.assessment, contested: result.evidence.assessment.response !== null,
        }
      : null,
    watched: reopened && await isWatched(ctx, { ...resultWatch(row), interval: cycleInterval(cycle) }),
    can: {
      self: owns && row.state === 'active' && !evidence?.assessment.self,
      review: assesses && !!evidence?.assessment.self && !result?.sealed,
      respond: owns && cycle.state === 'open' && !!evidence?.assessment.review && !evidence.assessment.response,
      reopen: reopened,
    },
  };
});

export const closingWorklist = defineQuery('goals.closingWorklist', async (ctx, input: { cycleId: Id }) => {
  const cycle = await requireCycle(ctx, input.cycleId);
  await requireCycleSteward(ctx, cycle);
  const rows = await ctx.tx.select({ id: goalsGoal.id, planId: goalsGoal.planId, state: goalsGoal.state }).from(goalsGoal).where(and(
    eq(goalsGoal.organizationId, ctx.organization.id), eq(goalsGoal.cycleId, cycle.id), inArray(goalsGoal.state, ['active', 'closed', 'proposed']),
  ));
  const visible = (await visibleGoals(ctx, { kind: 'goals', goalIds: rows.map(row => row.id) }, { logAllClasses: true }))
    .filter(item => item.row.ownerRelationshipId ? personHandOver(item) : item.view === 'full');
  const results = await latestResults(ctx, visible.map(({ row }) => row.id));
  const planIds = [...new Set(visible.map(({ row }) => row.planId))];
  const submitted = planIds.length === 0
    ? []
    : await ctx.tx.select({ id: goalsPlan.id }).from(goalsPlan).where(and(
        eq(goalsPlan.organizationId, ctx.organization.id), inArray(goalsPlan.id, planIds), eq(goalsPlan.state, 'submitted'),
      ));
  const pending = new Set(submitted.map(plan => plan.id));
  return {
    rows: visible.flatMap(({ row }) => {
      const result = results.get(row.id);
      const assessment = row.state === 'active' ? result?.evidence.assessment.self ? 'review' as const : 'self' as const : null;
      const pendingPlan = pending.has(row.planId);
      return assessment || pendingPlan ? [{ id: row.id, title: row.title, assessment, pendingPlan }] : [];
    }),
  };
});

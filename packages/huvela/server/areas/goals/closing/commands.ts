import { and, eq } from 'drizzle-orm';
import type { PermissionCode } from '@imans/app-kit';
import { z } from 'zod';
import { accessContext, authorize, scopesOf } from '../../../kernel/access';
import { recordAuditEvent } from '../../../kernel/audit';
import { type CommandContext, type OperationContext, defineCommand } from '../../../kernel/http';
import { Id } from '../../../kernel/ids';
import { defineEventType, publish } from '../../../kernel/outbox';
import { isWatched, reportWrite } from '../../../kernel/periods';
import type { TimelineReading } from '../../../kernel/timeline';
import { type CycleRow, cycleToday, requireCycle } from '../cycles/cycles';
import { GOALS_MANAGE, GOALS_REOPEN, GOALS_USE, goalCycleKind, notFound, refuse, requirePermission } from '../cycles/kinds';
import { goalsCycle } from '../cycles/schema';
import { lockIndicatorEvidence } from '../indicators/indicators';
import { grantCovers } from '../plans/authority';
import { definitions, ensureDefinition } from '../plans/definitions';
import type { initiativeDisposition } from '../plans/follow-up';
import { settleInitiatives } from '../plans/follow-up';
import { type GoalRow, findGoal, subjectOf } from '../plans/goals';
import { goalsGoal } from '../plans/schema';
import { visibleGoals } from '../plans/visibility';
import { type ResultEvidence, type ResultRow, type Review, type SelfAssessment, captureEvidence, factorKinds, latestResults, noAssessment, outcomes, reviewerOf } from './evidence';
import { goalsResult } from './schema';
import { cycleInterval, goalPeriods, indicatorReadingStream, resultWatch } from './streams';

export const cycleClosed = defineEventType('goals.cycle.closed.v1', z.object({ cycleId: Id.schema, lockId: Id.schema }));

export const text = z.string().trim().min(1).max(2000);
export const selfInput = z.object({ proposedOutcome: z.enum(outcomes), note: z.object({ worked: text, didNotWork: text, learned: text }), factors: z.array(z.object({ kind: z.enum(factorKinds), text })).max(20) });
export const reviewInput = z.object({ outcome: z.enum(outcomes), comment: text });

function checked<T>(schema: z.ZodType<T>, value: unknown): T {
  const result = schema.safeParse(value);
  if (!result.success) throw refuse('invalid_input', 'invalid_assessment');
  return result.data;
}

async function load(ctx: CommandContext, goalId: Id) {
  const found = await findGoal(ctx, goalId);
  if (!found) throw notFound('goal');
  const cycle = await requireCycle(ctx, found.cycleId, { lock: true });
  const goal = await findGoal(ctx, goalId, { lock: true });
  if (!goal) throw notFound('goal');
  if (goal.visibility === 'confidential' && !(await visibleGoals(ctx, { kind: 'goal', goalId })).length) throw notFound('goal');
  return { goal, cycle, previous: (await latestResults(ctx, [goal.id])).get(goal.id) };
}

async function author(ctx: CommandContext, goal: GoalRow, relationshipId: Id | null) {
  const viewer = await accessContext(ctx);
  if (!relationshipId || !viewer.relationshipIds.includes(relationshipId)) {
    if ((await visibleGoals(ctx, { kind: 'goal', goalId: goal.id })).length === 0) throw notFound('goal');
    throw refuse('no_access', 'not_assessment_author');
  }
  if (goal.ownerRelationshipId) await authorizePerson(ctx, goal, GOALS_USE);
  return { personId: viewer.personId, relationshipId, at: ctx.clock.now() };
}

function authorizePerson(ctx: OperationContext, goal: GoalRow, capability: PermissionCode) {
  return authorize(ctx, {
    capability,
    subject: { personId: goal.ownerPersonId, relationshipId: goal.ownerRelationshipId, legalEntityId: goal.ownerLegalEntityId, resource: { kind: subjectOf(goal).kind, id: goal.id } },
    classes: ['performance'],
  });
}

export async function mayReopen(ctx: OperationContext, goal: GoalRow) {
  if (!ctx.can(GOALS_REOPEN)) return false;
  return goal.ownerRelationshipId
    ? 'grantId' in (await authorizePerson(ctx, goal, GOALS_REOPEN)).allowedBy
    : grantCovers(ctx, GOALS_REOPEN, goal.ownerUnitId);
}

async function append(ctx: CommandContext, goal: GoalRow, previous: ResultRow | undefined, evidence: ResultEvidence, sealed: boolean, action: string, state = goal.state) {
  const [result] = await ctx.tx.insert(goalsResult).values({
    organizationId: ctx.organization.id, goalId: goal.id, number: (previous?.number ?? 0) + 1, sealed, evidence,
  }).returning() as [ResultRow];
  const goalVersion = goal.version + 1;
  await ctx.tx.update(goalsGoal).set({ state, version: goalVersion }).where(eq(goalsGoal.id, goal.id));
  await recordAuditEvent(ctx, {
    action,
    subject: subjectOf(goal),
    ...(action === 'goals.goal.reopened' && evidence.reopenedReason ? { reason: evidence.reopenedReason } : {}),
    changes: [
      { table: goalsResult, id: result.id, fields: [goalsResult.number, goalsResult.sealed, goalsResult.evidence] },
      { table: goalsGoal, id: goal.id, fields: [goalsGoal.state, goalsGoal.version] },
    ],
  });
  return { goalVersion, result: { id: result.id, version: result.number, final: sealed } };
}

async function reportResult(ctx: CommandContext, goal: GoalRow, cycle: CycleRow, id: Id) {
  await reportWrite(ctx, { ...resultWatch(goal), ...cycleInterval(cycle), cause: { kind: 'goal_result', id } });
}

type InitiativeChoices = { initiatives?: z.output<typeof initiativeDisposition> };

export const submitSelfAssessment = defineCommand('goals.submitSelfAssessment', async (ctx, input: SelfAssessment & { goalId: Id } & InitiativeChoices) => {
  return writeSelfAssessment(ctx, input);
});

export async function writeSelfAssessment(ctx: CommandContext, input: SelfAssessment & { goalId: Id } & InitiativeChoices, demoAuthor?: { personId: Id; relationshipId: Id }) {
  requirePermission(ctx, GOALS_USE);
  const { goal, cycle, previous } = await load(ctx, input.goalId);
  const relationshipId = goal.ownerRelationshipId ?? goal.accountableRelationshipId;
  const by = demoAuthor && demoAuthor.relationshipId === relationshipId ? { ...demoAuthor, at: ctx.clock.now() } : await author(ctx, goal, relationshipId);
  ctx.expectVersion(goal.version);
  if (goal.state !== 'active' || previous?.evidence.assessment.self) throw refuse('domain_rule_violated', 'self_assessment_unavailable');
  const on = cycleToday(ctx, cycle);
  await ensureDefinition(ctx, goal, on);
  const reviewer = await reviewerOf(ctx, goal, cycle, on);
  const closes = cycle.settings.secondAssessment === 'optional' || !reviewer || reviewer === by.relationshipId;
  if (closes) await settleInitiatives(ctx, goal, on, input.initiatives);
  const evidence = await captureEvidence(ctx, goal, cycle, {
    assessment: { ...noAssessment, self: { ...checked(selfInput, input), ...by } },
    closure: closes ? 'self_only' : null,
    reopenedReason: previous?.evidence.reopenedReason,
  });
  const sealed = closes && cycle.state === 'closed';
  const result = await append(ctx, goal, previous, evidence, sealed, 'goals.goal.self_assessed', closes ? 'closed' : 'active');
  if (sealed) await reportResult(ctx, goal, cycle, result.result.id);
  return result;
}

export const submitReview = defineCommand('goals.submitReview', async (ctx, input: Review & { goalId: Id } & InitiativeChoices) => {
  requirePermission(ctx, GOALS_USE);
  const { goal, cycle, previous } = await load(ctx, input.goalId);
  const on = cycleToday(ctx, cycle);
  const by = await author(ctx, goal, await reviewerOf(ctx, goal, cycle, on));
  ctx.expectVersion(goal.version);
  if (!previous?.evidence.assessment.self || previous.sealed || previous.evidence.assessment.self.relationshipId === by.relationshipId) {
    throw refuse('domain_rule_violated', 'review_unavailable');
  }
  const assessment = { ...previous.evidence.assessment, review: { ...checked(reviewInput, input), ...by } };
  if (goal.state !== 'closed') await settleInitiatives(ctx, goal, on, input.initiatives);
  const evidence = goal.state === 'closed'
    ? { ...previous.evidence, assessment, outcome: assessment.review.outcome, closure: 'assessed' as const }
    : await captureEvidence(ctx, goal, cycle, { assessment, closure: 'assessed', reopenedReason: previous.evidence.reopenedReason });
  const sealed = cycle.state === 'closed';
  const result = await append(ctx, goal, previous, evidence, sealed, 'goals.goal.reviewed', 'closed');
  if (sealed) await reportResult(ctx, goal, cycle, result.result.id);
  return result;
});

export const respondToAssessment = defineCommand('goals.respondToAssessment', async (ctx, input: { goalId: Id; text: string }) => {
  requirePermission(ctx, GOALS_USE);
  const { goal, cycle, previous } = await load(ctx, input.goalId);
  const by = await author(ctx, goal, goal.ownerRelationshipId ?? goal.accountableRelationshipId);
  ctx.expectVersion(goal.version);
  if (cycle.state === 'closed' || !previous?.evidence.assessment.review || previous.evidence.assessment.response) throw refuse('domain_rule_violated', 'response_unavailable');
  return append(ctx, goal, previous, {
    ...previous.evidence,
    assessment: { ...previous.evidence.assessment, response: { text: checked(text, input.text), ...by } },
  }, false, 'goals.goal.assessment_responded');
});

export const reopenGoal = defineCommand('goals.reopenGoal', async (ctx, input: { goalId: Id; reason: string }) => {
  requirePermission(ctx, GOALS_REOPEN);
  const { goal, cycle, previous } = await load(ctx, input.goalId);
  const allowed = await mayReopen(ctx, goal);
  if (!allowed) throw refuse('no_access', 'reopen_grant_required');
  ctx.expectVersion(goal.version);
  if (cycle.state !== 'closed' || !previous?.sealed || goal.state !== 'closed') throw refuse('domain_rule_violated', 'reopen_unavailable');
  const watched = await isWatched(ctx, { ...resultWatch(goal), interval: cycleInterval(cycle) });
  const result = await append(ctx, goal, previous, {
    ...previous.evidence,
    assessment: noAssessment,
    managerAtClose: null,
    outcome: null,
    closure: null,
    reopenedReason: checked(text, input.reason),
  }, false, 'goals.goal.reopened', 'active');
  await reportResult(ctx, goal, cycle, result.result.id);
  return { ...result, watched };
});

export async function sealCycle(ctx: CommandContext, cycle: CycleRow) {
  await lockIndicatorEvidence(ctx);
  const rows = await ctx.tx.select().from(goalsGoal).where(and(
    eq(goalsGoal.organizationId, ctx.organization.id), eq(goalsGoal.cycleId, cycle.id),
  )).orderBy(goalsGoal.id).for('update');
  const goals = rows.filter(goal => goal.state === 'active' || goal.state === 'closed');
  const results = await latestResults(ctx, goals.map(goal => goal.id));
  const uses: TimelineReading<unknown>[] = [];
  const watches = new Map<string, ReturnType<typeof resultWatch>>();
  for (const goal of goals) {
    const previous = results.get(goal.id);
    const on = cycleToday(ctx, cycle);
    const definition = await ensureDefinition(ctx, goal, on);
    const evidence = goal.state === 'closed' && previous?.evidence.closure
      ? previous.evidence
      : await captureEvidence(ctx, goal, cycle, { closure: 'administrative', assessment: previous?.evidence.assessment });
    if (definition.state === 'known' && definition.id === evidence.definitionId) uses.push(definition);
    if (evidence.baseline && evidence.baseline.id !== definition.id) {
      const baseline = await definitions.at(ctx, { subjectId: goal.id, date: evidence.baseline.capturedOn });
      if (baseline.state === 'known' && baseline.id === evidence.baseline.id) uses.push(baseline);
    }
    const watch = resultWatch(goal);
    watches.set(`${watch.stream}:${watch.subjectId}`, watch);
    for (const subjectId of evidence.indicatorIds ?? []) {
      const stream = indicatorReadingStream.name;
      watches.set(`${stream}:${subjectId}`, { stream, subjectId });
    }
    const result = await append(ctx, goal, previous, evidence, true, 'goals.goal.result_sealed', 'closed');
    await reportResult(ctx, goal, cycle, result.result.id);
  }
  const lock = await goalPeriods.lock(ctx, { kind: 'goal_cycle', ...cycleInterval(cycle), artifact: { kind: 'goal_cycle', id: cycle.id }, uses, watches: [...watches.values()] });
  const version = cycle.version + 1;
  await ctx.tx.update(goalsCycle).set({ state: 'closed', closedAt: ctx.clock.now(), version }).where(eq(goalsCycle.id, cycle.id));
  await recordAuditEvent(ctx, {
    action: 'goals.cycle.closed', subject: { kind: goalCycleKind, id: cycle.id },
    changes: [{ table: goalsCycle, id: cycle.id, fields: [goalsCycle.state, goalsCycle.closedAt, goalsCycle.version] }],
  });
  await publish(ctx, cycleClosed, { subject: { kind: goalCycleKind, id: cycle.id }, data: { cycleId: cycle.id, lockId: lock.id } });
  return { cycleId: cycle.id, version, lock };
}

export async function requireCycleSteward(ctx: OperationContext, cycle: CycleRow) {
  requirePermission(ctx, GOALS_MANAGE);
  const { scopes } = await scopesOf(ctx, { capability: GOALS_MANAGE });
  const covers = scopes.some(scope =>
    (scope.unitIds === null || (cycle.scopeUnitId !== null && scope.unitIds.includes(cycle.scopeUnitId)))
    && (scope.legalEntityIds === null || (cycle.scopeLegalEntityId !== null && scope.legalEntityIds.includes(cycle.scopeLegalEntityId))));
  if (!covers) throw refuse('no_access', 'cycle_outside_scope');
}

export const closeCycle = defineCommand('goals.closeCycle', async (ctx, input: { cycleId: Id }) => {
  requirePermission(ctx, GOALS_MANAGE);
  const cycle = await requireCycle(ctx, input.cycleId, { lock: true });
  await requireCycleSteward(ctx, cycle);
  ctx.expectVersion(cycle.version);
  if (cycle.state === 'closed') throw refuse('domain_rule_violated', 'cycle_closed');
  return sealCycle(ctx, cycle);
});

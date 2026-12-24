import { createHash } from 'node:crypto';
import { and, asc, eq, inArray, sql } from 'drizzle-orm';
import { accessContext, readWithAccess } from '../../../kernel/access';
import { type Resolution, cancelCase, defineRequestType, openCase, pendingApprovals } from '../../../kernel/approvals';
import { recordAuditEvent } from '../../../kernel/audit';
import { type CommandContext, type OperationContext, defineCommand, defineQuery } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import { LocalDate } from '../../../kernel/time';
import { unitTree } from '../../org';
import { type CycleRow, cycleToday, requireCycle } from '../cycles/cycles';
import { GOALS_STEWARD_PROFILE, GOALS_USE, goalPlanKind, notFound, refuse } from '../cycles/kinds';
import { authorityOver } from './authority';
import { snapshotOf } from './definitions';
import type { Definition } from './domain/definition';
import { type GoalRow, type Revision, activateDefinition, applyCancellation, applyRevision, checkedDefinition, ownerFactsOfGoal, requireGoalsUser } from './goals';
import { type PlanSnapshot, goalsGoal, goalsPlan, goalsPlanVersion } from './schema';
import { visibleGoals } from './visibility';

type Plan = typeof goalsPlan.$inferSelect;

async function pendingPlanSteps(ctx: OperationContext) {
  return (await pendingApprovals(ctx, {})).filter(step => step.requestType === 'goals.plan' && step.subject.kind === goalPlanKind);
}

export async function planApproverMemberships(ctx: OperationContext, personId: Id) {
  const actor = await accessContext(ctx);
  const steps = actor.personId === personId ? await pendingPlanSteps(ctx) : [];
  const ids = steps.map(step => step.subject.id);
  return sql`select ${goalsPlan.id}, 'plan_approver', ${actor.today}::date, null::date from ${goalsPlan}
    where ${goalsPlan.organizationId} = ${ctx.organization.id} and ${ids.length > 0 ? inArray(goalsPlan.id, ids) : sql`false`}`;
}

/** The immutable version being decided, available only to a pending decider of that case. */
export const planForApproval = defineQuery('goals.planForApproval', async (ctx, input: { planId: Id }) => {
  requireGoalsUser(ctx);
  const steps = (await pendingPlanSteps(ctx)).filter(step => step.subject.id === input.planId);
  if (!ctx.can(GOALS_USE) || steps.length === 0) throw notFound('goal_plan');
  const [row] = await readWithAccess(ctx, {
    capability: GOALS_USE,
    subjectKind: goalPlanKind,
    subject: { record: goalsPlan.id, person: goalsPlan.ownerPersonId, relationship: goalsPlan.ownerRelationshipId, legalEntity: goalsPlan.ownerLegalEntityId, unit: goalsPlan.ownerUnitId },
    tables: goalsPlanVersion,
    query: ({ where, select }) => ctx.tx.select({ id: goalsPlan.id, snapshot: goalsPlanVersion.snapshot, number: goalsPlanVersion.number, ...select }).from(goalsPlan)
      .innerJoin(goalsPlanVersion, and(eq(goalsPlanVersion.organizationId, goalsPlan.organizationId), eq(goalsPlanVersion.id, goalsPlan.submittedVersionId)))
      .where(and(eq(goalsPlan.organizationId, ctx.organization.id), eq(goalsPlan.id, input.planId), eq(goalsPlan.state, 'submitted'), inArray(goalsPlan.approvalCaseId, steps.map(step => step.caseId)), where)),
  });
  if (!row?.snapshot) throw notFound('goal_plan');
  const saved = row.snapshot;
  const ids = new Set(saved.goals.map(({ id }) => id));
  const confidential = (await planRows(ctx, input.planId)).filter(goal => goal.visibility === 'confidential' && ids.has(goal.id));
  if (!confidential.length) return { id: row.id, version: row.number, snapshot: saved };
  const visible = new Set((await visibleGoals(ctx, { kind: 'goals', goalIds: confidential.map(({ id }) => id) })).map(({ row: goal }) => goal.id));
  const hidden = new Set<string>(confidential.filter(({ id }) => !visible.has(id)).map(({ id }) => id));
  const goals = saved.goals.filter(({ id }) => !hidden.has(id));
  if (!goals.length || (saved.revision && hidden.has(saved.revision.goalId))) throw notFound('goal_plan');
  return { id: row.id, version: row.number, snapshot: { ...saved, goals, activate: saved.activate.filter(id => !hidden.has(id)) } };
});

export async function lockPlan(ctx: CommandContext, id: Id): Promise<Plan> {
  const [plan] = await ctx.tx.select().from(goalsPlan).where(and(eq(goalsPlan.organizationId, ctx.organization.id), eq(goalsPlan.id, id))).for('update');
  if (!plan) throw notFound('goal_plan');
  return plan;
}

export async function planRows(ctx: OperationContext, planId: Id) {
  return ctx.tx.select().from(goalsGoal).where(and(eq(goalsGoal.organizationId, ctx.organization.id), eq(goalsGoal.planId, planId))).orderBy(asc(goalsGoal.id));
}

export function checkPlanWeights(cycle: CycleRow, rows: readonly GoalRow[], replacement?: { id: Id; weight: string | null }) {
  if (!cycle.settings.goalWeights) return;
  const included = rows.filter(row => row.state !== 'cancelled' && (!replacement || row.state === 'active' || row.id === replacement.id));
  const weights = included.map(row => row.id === replacement?.id ? replacement.weight : row.weight);
  const units = (value: string) => {
    const [whole, fraction = ''] = value.split('.');
    return BigInt(whole ?? '0') * 1_000_000n + BigInt(fraction.padEnd(6, '0'));
  };
  if (weights.some(value => value === null) || weights.reduce((sum, value) => sum + (value ? units(value) : 0n), 0n) !== 1_000_000n) {
    throw refuse('domain_rule_violated', 'plan_weights_total');
  }
}

function subjectOfPlan(plan: Plan) {
  return { kind: goalPlanKind, id: plan.id, personId: plan.ownerPersonId, relationshipId: plan.ownerRelationshipId, legalEntityId: plan.ownerLegalEntityId };
}

async function movePlan(ctx: CommandContext, plan: Plan, values: Partial<typeof goalsPlan.$inferInsert>, action: string) {
  await ctx.tx.update(goalsPlan).set({ ...values, version: plan.version + 1 }).where(eq(goalsPlan.id, plan.id));
  await recordAuditEvent(ctx, {
    action: `goals.plan.${action}`,
    subject: {
      kind: goalPlanKind,
      id: plan.id,
      ...(plan.ownerPersonId ? { personId: plan.ownerPersonId } : {}),
      ...(plan.ownerRelationshipId ? { employmentRelationshipId: plan.ownerRelationshipId } : {}),
      ...(plan.ownerLegalEntityId ? { legalEntityId: plan.ownerLegalEntityId } : {}),
    },
    changes: [{ table: goalsPlan, id: plan.id, fields: [goalsPlan.state, goalsPlan.version, goalsPlan.submittedVersionId, goalsPlan.approvalCaseId] }],
  });
}

async function submitVersion(ctx: CommandContext, plan: Plan, cycle: CycleRow, rows: readonly GoalRow[], snapshot: PlanSnapshot, approval: boolean) {
  const actor = ctx.actor.kind === 'user' ? ctx.actor.userId : ctx.actor.principalId;
  const [saved] = await ctx.tx.insert(goalsPlanVersion).values({
    organizationId: ctx.organization.id,
    planId: plan.id,
    number: plan.version + 1,
    contentHash: createHash('sha256').update(JSON.stringify(snapshot)).digest('hex'),
    submittedBy: actor,
    snapshot,
  }).returning();
  if (!saved) throw new Error('Could not write Goal Plan version');
  await recordAuditEvent(ctx, {
    action: 'goals.plan.version_recorded',
    subject: { kind: goalPlanKind, id: plan.id },
    changes: [{ table: goalsPlanVersion, id: saved.id, fields: [goalsPlanVersion.number, goalsPlanVersion.contentHash, goalsPlanVersion.snapshot] }],
  });
  if (!approval) {
    await activateRows(ctx, cycle, rows, snapshot);
    await movePlan(ctx, plan, { state: 'approved', submittedVersionId: saved.id, approvalCaseId: null }, 'approved');
    return { outcome: 'activated' as const, planId: plan.id, version: plan.version + 1 };
  }
  const on = cycleToday(ctx, cycle);
  const unit = plan.ownerUnitId ? (await unitTree(ctx, { on })).units.find(item => item.id === plan.ownerUnitId) : null;
  const actorPerson = (await accessContext(ctx)).personId;
  const submittedByManager = !!actorPerson && !!plan.ownerRelationshipId && rows.length > 0
    && (await authorityOver(ctx, ownerFactsOfGoal(rows[0]!), on)) === 'manager';
  const result = await openCase(ctx, {
    requestType: 'goals.plan',
    subject: subjectOfPlan(plan),
    revision: saved.id,
    excludedPersons: actorPerson ? [actorPerson] : [],
    facts: {
      ownerKind: plan.ownerKind,
      cycleId: plan.cycleId,
      goalCount: snapshot.goals.length,
      hasAssignedGoals: rows.some(row => row.setBy === 'manager'),
      isRevision: !!snapshot.revision || rows.some(row => row.state === 'active'),
      parentUnitId: unit?.parentId ?? null,
      submittedByManager,
    },
  });
  if (result.status === 'not_coverable') throw refuse('domain_rule_violated', 'plan_not_coverable');
  await movePlan(ctx, plan, { state: 'submitted', submittedVersionId: saved.id, approvalCaseId: result.caseId }, 'submitted');
  return { outcome: 'submitted' as const, planId: plan.id, version: plan.version + 1, caseId: result.caseId };
}

const snapshotsOf = (ctx: OperationContext, rows: readonly GoalRow[]) => Promise.all(rows.filter(row => row.state !== 'cancelled')
  .map(async row => ({ id: row.id, definition: await snapshotOf(ctx, row) })));

export async function requestRevision(ctx: CommandContext, plan: Plan, row: GoalRow, definition: Definition, revision: Revision & { cancel?: true }) {
  const cycle = await requireCycle(ctx, plan.cycleId);
  const rows = await planRows(ctx, plan.id);
  const goals = (await snapshotsOf(ctx, rows)).map(item => item.id === row.id ? { ...item, definition } : item);
  return submitVersion(ctx, plan, cycle, rows, { goals, activate: [], revision: { goalId: row.id, ...revision } }, true);
}

async function activateRows(ctx: CommandContext, cycle: CycleRow, rows: readonly GoalRow[], snapshot: PlanSnapshot) {
  for (const row of rows) {
    if (snapshot.activate.includes(row.id) && (row.state === 'draft' || row.state === 'proposed')) await activateDefinition(ctx, row, cycle);
  }
}

async function forPlanCommand(ctx: CommandContext, id: Id) {
  requireGoalsUser(ctx);
  const plan = await lockPlan(ctx, id);
  const cycle = await requireCycle(ctx, plan.cycleId, { lock: true });
  const rows = await planRows(ctx, plan.id);
  const first = rows[0];
  const on = cycleToday(ctx, cycle);
  if (!first || !(await authorityOver(ctx, { ...ownerFactsOfGoal(first), accountablePersonId: null }, on))) throw notFound('goal_plan');
  ctx.expectVersion(plan.version);
  if (cycle.state === 'closed') throw refuse('domain_rule_violated', 'cycle_closed');
  return { plan, cycle, rows };
}

export const submitPlan = defineCommand('goals.submitPlan', async (ctx, input: { planId: Id }) => {
  const { plan, cycle, rows } = await forPlanCommand(ctx, input.planId);
  if (plan.state === 'submitted') throw refuse('domain_rule_violated', 'plan_under_review');
  const activate = rows.filter(row => row.state === 'draft' || row.state === 'proposed').map(row => row.id);
  if (activate.length === 0) throw refuse('domain_rule_violated', 'plan_empty');
  checkPlanWeights(cycle, rows);
  const goals = await snapshotsOf(ctx, rows);
  for (const { id, definition } of goals) if (activate.includes(id)) checkedDefinition(definition, cycle);
  return submitVersion(ctx, plan, cycle, rows, { goals, activate }, cycle.settings.approval !== 'none');
});

export const withdrawPlan = defineCommand('goals.withdrawPlan', async (ctx, input: { planId: Id }) => {
  const { plan } = await forPlanCommand(ctx, input.planId);
  if (plan.state !== 'submitted' || !plan.approvalCaseId) throw refuse('domain_rule_violated', 'plan_not_submitted');
  await cancelCase(ctx, { caseId: plan.approvalCaseId, reason: 'Goal Plan withdrawn' });
  return { planId: plan.id, version: plan.version + 1 };
});

async function onResolved(ctx: CommandContext, resolution: Resolution) {
  const plan = await lockPlan(ctx, resolution.subject.id);
  if (plan.state !== 'submitted' || plan.approvalCaseId !== resolution.caseId || plan.submittedVersionId !== resolution.revision) return;
  const cycle = await requireCycle(ctx, plan.cycleId, { lock: true });
  if (resolution.state === 'approved' && cycle.state === 'open') {
    const [version] = await ctx.tx.select().from(goalsPlanVersion).where(and(
      eq(goalsPlanVersion.organizationId, ctx.organization.id), eq(goalsPlanVersion.planId, plan.id), eq(goalsPlanVersion.id, plan.submittedVersionId),
    ));
    if (!version) throw new Error('Goal Plan version does not exist');
    const rows = await planRows(ctx, plan.id);
    await activateRows(ctx, cycle, rows, version.snapshot);
    if (version.snapshot.revision) {
      const revision = version.snapshot.revision;
      const row = rows.find(item => item.id === revision.goalId);
      const proposed = version.snapshot.goals.find(item => item.id === revision.goalId);
      if (row?.state === 'active' && revision.cancel) await applyCancellation(ctx, row, cycle, revision.reason);
      else if (row?.state === 'active' && proposed) await applyRevision(ctx, row, cycle, proposed.definition, { ...revision, effectiveOn: LocalDate.parse(revision.effectiveOn) });
    }
    await movePlan(ctx, plan, { state: 'approved' }, 'approved');
    return;
  }
  const withdrawn = resolution.state === 'withdrawn' || resolution.state === 'cancelled';
  await movePlan(ctx, plan, { state: withdrawn ? 'open' : 'returned' }, withdrawn ? 'withdrawn' : 'returned');
}

const steward = { kind: 'profile_holders', profile: GOALS_STEWARD_PROFILE } as const;

export const goalPlanRequest = defineRequestType({
  key: 'goals.plan',
  labelKey: 'huvela.goals.plans.approval_label',
  subjectKind: goalPlanKind,
  link: ({ id }) => `/huvela/goals/plans/${id}`,
  soleAuthority: false,
  facts: { ownerKind: 'code', cycleId: 'text', goalCount: 'number', hasAssignedGoals: 'boolean', isRevision: 'boolean', parentUnitId: 'unit', submittedByManager: 'boolean' },
  defaultRoute: {
    stages: [
      { key: 'manager', approvers: [{ kind: 'line_manager', level: 1 }], quorum: { kind: 'any' }, conditions: [{ fact: 'ownerKind', operator: 'eq', value: 'relationship' }, { fact: 'submittedByManager', operator: 'eq', value: false }] },
      { key: 'next_manager', approvers: [{ kind: 'line_manager', level: 2 }], quorum: { kind: 'any' }, conditions: [{ fact: 'ownerKind', operator: 'eq', value: 'relationship' }, { fact: 'submittedByManager', operator: 'eq', value: true }] },
      { key: 'parent_head', approvers: [{ kind: 'unit_head', unitFact: 'parentUnitId' }], quorum: { kind: 'any' }, conditions: [{ fact: 'parentUnitId', operator: 'present' }] },
      { key: 'steward', approvers: [steward], quorum: { kind: 'any' }, conditions: [{ fact: 'ownerKind', operator: 'ne', value: 'relationship' }, { fact: 'parentUnitId', operator: 'absent' }] },
    ],
    fallback: steward,
  },
  onResolved,
});

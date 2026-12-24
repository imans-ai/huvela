/** Journey-owned evidence references: Goals owns the work, the engine owns the Task. */
import { and, eq, gte, inArray, lte, or } from 'drizzle-orm';
import { z } from 'zod';
import { recordAuditEvent } from '../../../kernel/audit';
import { HuvelaError } from '../../../kernel/errors';
import { type CommandContext, type OperationContext, defineQuery } from '../../../kernel/http';
import { Id, defineSubjectKind } from '../../../kernel/ids';
import { people } from '../../../kernel/people-port';
import { Duration } from '../../../kernel/quantities';
import { type DueWork, defineWorkKind, schedule } from '../../../kernel/scheduler';
import { Instant, type LocalDate } from '../../../kernel/time';
import { requireCycle } from '../cycles/cycles';
import { refuse } from '../cycles/kinds';
import { checkOwnerInScope, hasPerformanceTrait } from '../cycles/scope';
import { goalsCycle } from '../cycles/schema';
import { applyCancellation, requireGoalsUser, writeDraft } from './goals';
import { lockPlan } from './plan-lifecycle';
import { goalsGoal, goalsJourneyAction, goalsKeyResult } from './schema';
import { lockSourceGraph } from './sources';
import { currentTemplates, writeBatch } from './templates';
import { visibleGoals } from './visibility';

export const journeyActionKind = defineSubjectKind('goal_journey_action');
export const retryInitialGoals = defineWorkKind('goals.retryInitialGoals', z.object({ id: Id.schema }));
type Action = typeof goalsJourneyAction.$inferSelect;

async function findAction(ctx: OperationContext, id: Id, lock = false) {
  const query = ctx.tx.select().from(goalsJourneyAction).where(and(eq(goalsJourneyAction.organizationId, ctx.organization.id), eq(goalsJourneyAction.id, id)));
  return (lock ? await query.for('update') : await query)[0];
}

async function matchingCycle(ctx: OperationContext, relationshipId: Id, on: LocalDate) {
  const cycles = await ctx.tx.select().from(goalsCycle).where(and(
    eq(goalsCycle.organizationId, ctx.organization.id), eq(goalsCycle.state, 'open'), lte(goalsCycle.startsOn, on), gte(goalsCycle.endsOn, on),
  ));
  const scopeRank = { org_unit: 0, legal_entity: 1, organization: 2 };
  cycles.sort((a, b) => scopeRank[a.scopeKind] - scopeRank[b.scopeKind] || b.startsOn.localeCompare(a.startsOn) || a.endsOn.localeCompare(b.endsOn) || a.id.localeCompare(b.id));
  for (const cycle of cycles) {
    try {
      await checkOwnerInScope(ctx, cycle, { kind: 'relationship', relationshipId }, on);
      return cycle;
    }
    catch (error) {
      if (!HuvelaError.is(error, 'invalid_input')) throw error;
    }
  }
  return null;
}

async function initialEligibility(ctx: OperationContext, action: Action) {
  const relationship = await people(ctx).employment(ctx, { relationshipId: action.relationshipId });
  // Before the hire is in force, its fact group may not yet be available to Goals.
  const on = relationship?.start ?? action.referenceDate;
  if (!relationship || !on) return { state: 'waiting' } as const;
  const [facts] = await people(ctx).relationshipFacts(ctx, { on, relationshipIds: [action.relationshipId] });
  if (!facts) return { state: 'waiting' } as const;
  if (!(await hasPerformanceTrait(ctx, action.relationshipId, on))) return { state: 'not_applicable' } as const;
  return { state: 'eligible', on } as const;
}

async function tryInitial(ctx: CommandContext, action: Action) {
  if (action.cancelledAt || action.cycleId) return;
  const eligibility = await initialEligibility(ctx, action);
  if (eligibility.state === 'not_applicable') return;
  const cycle = eligibility.state === 'eligible' ? await matchingCycle(ctx, action.relationshipId, eligibility.on) : null;
  if (!cycle || eligibility.state !== 'eligible') {
    const due = Instant.plus(ctx.clock.now(), Duration.hours(24));
    await schedule(ctx, retryInitialGoals, { subject: { kind: journeyActionKind, id: action.id }, key: `${action.id}:${due}`, due, payload: { id: action.id } });
    return;
  }
  const { on } = eligibility;
  const manager = await people(ctx).managerOf(ctx, { relationshipId: action.relationshipId, on });
  const batchIds: Id[] = [];
  for (const id of action.templateIds) {
    const [template] = await currentTemplates(ctx, Id.parse(id));
    if (!template) throw refuse('invalid_input', 'unknown_template', ['params', 'templateIds']);
    const batchId = await writeBatch(ctx, cycle.id, template.versionId);
    await writeDraft(ctx, {
      cycleId: cycle.id, batchId, owner: { kind: 'relationship', relationshipId: action.relationshipId }, definition: template.definition,
    }, { on, as: 'manager', asRelationshipId: manager.relationshipId, template: true, journey: true });
    batchIds.push(batchId);
  }
  await ctx.tx.update(goalsJourneyAction).set({ cycleId: cycle.id, batchIds }).where(eq(goalsJourneyAction.id, action.id));
  await recordAuditEvent(ctx, {
    action: 'goals.journey.initial_prepared', subject: { kind: journeyActionKind, id: action.id, employmentRelationshipId: action.relationshipId },
    changes: [{ table: goalsJourneyAction, id: action.id, fields: [goalsJourneyAction.cycleId, goalsJourneyAction.batchIds] }],
  });
}

export async function retryInitial(ctx: CommandContext, work: DueWork<{ id: Id }>) {
  await lockSourceGraph(ctx);
  const action = await findAction(ctx, work.payload.id, true);
  if (action) await tryInitial(ctx, action);
}

interface StartInput {
  readonly journeyId: Id;
  readonly itemKey: string;
  readonly relationshipId: Id;
  readonly referenceDate?: LocalDate | null;
  readonly params: Readonly<Record<string, unknown>>;
}

export async function startInitial(ctx: CommandContext, input: StartInput) {
  await lockSourceGraph(ctx);
  const [existing] = await ctx.tx.select().from(goalsJourneyAction).where(and(
    eq(goalsJourneyAction.organizationId, ctx.organization.id), eq(goalsJourneyAction.journeyId, input.journeyId), eq(goalsJourneyAction.itemKey, input.itemKey),
  ));
  if (existing) return existing.id;
  // The installed Journey template editor only declares scalar params. Text is a comma-separated list.
  const raw = input.params.templateIds;
  const parsed = z.array(Id.schema).max(10).safeParse(typeof raw === 'string' ? raw.split(',').map(id => id.trim()).filter(Boolean) : raw ?? []);
  if (!parsed.success) throw refuse('invalid_input', 'invalid_template_ids', ['params', 'templateIds']);
  const templateIds = [...new Set(parsed.data)];
  for (const id of templateIds) if ((await currentTemplates(ctx, id)).length === 0) throw refuse('invalid_input', 'unknown_template', ['params', 'templateIds']);
  const [action] = await ctx.tx.insert(goalsJourneyAction).values({
    organizationId: ctx.organization.id, journeyId: input.journeyId, itemKey: input.itemKey,
    relationshipId: input.relationshipId, referenceDate: input.referenceDate, templateIds,
  }).returning();
  await recordAuditEvent(ctx, {
    action: 'goals.journey.initial_started', subject: { kind: journeyActionKind, id: action!.id, employmentRelationshipId: input.relationshipId },
    changes: [{ table: goalsJourneyAction, id: action!.id, fields: [goalsJourneyAction.journeyId, goalsJourneyAction.relationshipId] }],
  });
  await tryInitial(ctx, action!);
  return action!.id;
}

export async function initialStatus(ctx: OperationContext, ref: string) {
  const action = Id.is(ref) ? await findAction(ctx, ref) : undefined;
  if (!action || action.cancelledAt) return 'cancelled' as const;
  if (!action.cycleId) return (await initialEligibility(ctx, action)).state === 'not_applicable' ? 'done' as const : 'blocked' as const;
  const [active] = await ctx.tx.select({ id: goalsGoal.id }).from(goalsGoal).where(and(
    eq(goalsGoal.organizationId, ctx.organization.id), eq(goalsGoal.cycleId, action.cycleId), eq(goalsGoal.ownerRelationshipId, action.relationshipId), eq(goalsGoal.state, 'active'),
  )).limit(1);
  return active ? 'done' as const : 'open' as const;
}

export async function reverseInitial(ctx: CommandContext, ref: string, reason: string) {
  await lockSourceGraph(ctx);
  const action = Id.is(ref) ? await findAction(ctx, ref, true) : undefined;
  if (!action || action.cancelledAt) return 'nothing_to_reverse' as const;
  const rows = action.batchIds.length
    ? await ctx.tx.select().from(goalsGoal).where(and(
        eq(goalsGoal.organizationId, ctx.organization.id), inArray(goalsGoal.batchId, action.batchIds.map(Id.parse)),
      ))
    : [];
  let touched = false;
  for (const draft of rows) {
    const plan = await lockPlan(ctx, draft.planId);
    const [row] = await ctx.tx.select().from(goalsGoal).where(eq(goalsGoal.id, draft.id)).for('update');
    if (!row || row.state === 'cancelled') continue;
    const cycle = await requireCycle(ctx, row.cycleId);
    if (row.version !== 1 || row.state !== 'draft' || plan.state === 'submitted' || cycle.state === 'closed') touched = true;
    else await applyCancellation(ctx, row, cycle, reason);
  }
  await ctx.tx.update(goalsJourneyAction).set({ cancelledAt: ctx.clock.now() }).where(eq(goalsJourneyAction.id, action.id));
  await recordAuditEvent(ctx, {
    action: 'goals.journey.initial_reversed', subject: { kind: journeyActionKind, id: action.id, employmentRelationshipId: action.relationshipId },
    changes: [{ table: goalsJourneyAction, id: action.id, fields: [goalsJourneyAction.cancelledAt] }],
  });
  return touched ? 'needs_human' as const : rows.length ? 'reversed' as const : 'nothing_to_reverse' as const;
}

async function unsettled(ctx: OperationContext, relationshipId: Id) {
  const reporters = ctx.tx.select({ id: goalsKeyResult.goalId }).from(goalsKeyResult).where(and(
    eq(goalsKeyResult.organizationId, ctx.organization.id), eq(goalsKeyResult.reporterRelationshipId, relationshipId), eq(goalsKeyResult.state, 'active'),
  ));
  return ctx.tx.select({ id: goalsGoal.id }).from(goalsGoal).where(and(
    eq(goalsGoal.organizationId, ctx.organization.id), inArray(goalsGoal.state, ['draft', 'proposed', 'active']),
    or(eq(goalsGoal.ownerRelationshipId, relationshipId), eq(goalsGoal.accountableRelationshipId, relationshipId), inArray(goalsGoal.id, reporters)),
  ));
}

export async function settlementStatus(ctx: OperationContext, ref: string) {
  if (!Id.is(ref)) return 'cancelled' as const;
  return (await unsettled(ctx, ref)).length ? 'open' as const : 'done' as const;
}

export const goalsToSettle = defineQuery('goals.goalsToSettle', async (ctx, input: { relationshipId: Id }) => {
  requireGoalsUser(ctx);
  const rows = await unsettled(ctx, input.relationshipId);
  return (await visibleGoals(ctx, { kind: 'goals', goalIds: rows.map(({ id }) => id) }))
    .filter(({ view }) => view === 'full').map(({ row }) => ({ id: row.id, title: row.title, state: row.state }));
});

/**
 * The reads of goals, each through the area's one visibility rule (`visibleGoals`):
 *
 * - `myGoals(ctx, { cycleId? })`: the viewer's own goals (owned by one of their relationships, or
 *   collective goals they are Accountable for) and the goals they contribute to or report for, with
 *   the relationships they may draft for and the cycles open to drafting.
 * - `goal(ctx, { goalId })`: the shared detail, in the projection the viewer gets, with what they
 *   may do; `not_found` for a goal they may not see (a confidential one is absent).
 * - `collectiveGoals(ctx, { cycleId, unitId? })`: the Organization's and units' goals of a cycle
 *   (the units under `unitId` when given), never ordered by progress.
 * - `personGoals(ctx, { personId })`: the goals of one Person's relationships, for the Person Record.
 *
 * Lists are ordered by cycle and by when the goal was drafted, never by progress or attainment.
 */
import { and, eq, gt, isNull, lte, or, sql } from 'drizzle-orm';
import { accessContext } from '../../../kernel/access';
import { type OperationContext, defineQuery } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import { people } from '../../../kernel/people-port';
import { getLegalEntity } from '../../../kernel/structure';
import { LocalDate, TimeZone, today } from '../../../kernel/time';
import { type CycleView, cycleToday, cycleViews, requireCycle } from '../cycles/cycles';
import { GOALS_MANAGE, GOALS_USE, notFound } from '../cycles/kinds';
import { hasPerformanceTrait } from '../cycles/scope';
import { goalsCycle } from '../cycles/schema';
import { authorityOver } from './authority';
import { followUpOf } from './follow-up';
import { freeEdit, ownerFactsOfGoal, requireGoalsUser } from './goals';
import { type Abilities, type GoalCard, goalCards, goalDetails } from './views';
import { goalsGoal, goalsNamedViewer } from './schema';
import { type GoalLens, type VisibleGoal, visibleGoals, visibleGoalsWhere } from './visibility';

/** What the viewer may do with a goal they see in full. */
async function abilitiesOf(ctx: OperationContext, goal: VisibleGoal): Promise<Abilities> {
  const row = goal.row;
  const cycle = await requireCycle(ctx, row.cycleId);
  const on = cycleToday(ctx, cycle);
  const authority = await authorityOver(ctx, ownerFactsOfGoal(row), LocalDate.min(LocalDate.max(on, cycle.startsOn), cycle.endsOn));
  const open = cycle.state === 'open' && row.state !== 'closed' && row.state !== 'cancelled';
  if (!authority || !open) return { edit: false, activate: false, cancel: false, reassign: false, manageAudience: false };
  const free = freeEdit(row, cycle, on);
  return {
    edit: true,
    activate: row.state === 'draft' && cycle.settings.approval === 'none' && !cycle.settings.goalWeights,
    cancel: true,
    reassign: free,
    manageAudience: true,
  };
}

/** The shared detail of one goal the viewer sees; `not_found` otherwise. */
export async function goalDetailOf(ctx: OperationContext, goalId: Id) {
  const [seen] = await visibleGoals(ctx, { kind: 'goal', goalId });
  if (!seen) throw notFound('goal');
  const [detail] = await goalDetails(ctx, [seen], goal => abilitiesOf(ctx, goal));
  const canList = detail?.can.manageAudience && seen.row.visibility === 'confidential';
  const on = (await accessContext(ctx)).today;
  const viewers = canList
    ? await ctx.tx.select().from(goalsNamedViewer).where(and(eq(goalsNamedViewer.organizationId, ctx.organization.id), eq(goalsNamedViewer.goalId, goalId),
        lte(goalsNamedViewer.validFrom, on), or(isNull(goalsNamedViewer.validTo), gt(goalsNamedViewer.validTo, on))))
    : [];
  const names = viewers.length ? await people(ctx).displayNames(ctx, { personIds: viewers.map(({ personId }) => personId), purpose: 'everyday' }) : new Map<Id, string>();
  return { ...detail!, ...await followUpOf(ctx, seen), namedViewers: viewers.map(({ relationshipId, personId }) => ({ relationshipId, name: names.get(personId) ?? null })) };
}

async function cardsIn(ctx: OperationContext, lens: GoalLens, options: { readonly withCancelled?: boolean } = {}): Promise<GoalCard[]> {
  const seen = await visibleGoals(ctx, lens);
  return goalCards(ctx, options.withCancelled ? seen : seen.filter(goal => goal.row.state !== 'cancelled'));
}

/** One of the viewer's relationships they may own goals through (the `performance` trait today). */
export interface DraftableRelationship {
  readonly relationshipId: Id;
  readonly legalEntityName: string;
}

export interface MyGoals {
  /** Goals of the viewer's own relationships and collective goals they are Accountable for. */
  readonly owned: readonly GoalCard[];
  /** Goals they contribute to or report a Key Result for. */
  readonly involved: readonly GoalCard[];
  /** The relationships they may draft their own goals for. */
  readonly relationships: readonly DraftableRelationship[];
  /** The cycles still open, for the switcher and the draft form. */
  readonly cycles: readonly CycleView[];
}

export const myGoals = defineQuery('goals.myGoals', async (ctx, input: { cycleId?: Id | null }): Promise<MyGoals> => {
  requireGoalsUser(ctx);
  const viewer = await accessContext(ctx);
  const cards = await cardsIn(ctx, { kind: 'mine', cycleId: input.cycleId ?? null });
  const mine = (card: GoalCard) => (card.owner.personId !== null && card.owner.personId === viewer.personId)
    || (card.owner.kind !== 'relationship' && card.accountable?.personId === viewer.personId);
  const on = today(ctx.clock, TimeZone.utc);
  const relationships: DraftableRelationship[] = [];
  for (const relationshipId of viewer.relationshipIds) {
    if (!(await hasPerformanceTrait(ctx, relationshipId, on))) continue;
    const facts = await people(ctx).employment(ctx, { relationshipId });
    if (!facts) continue;
    relationships.push({ relationshipId, legalEntityName: (await getLegalEntity(ctx, { id: facts.legalEntityId })).displayName });
  }
  const open = await ctx.tx.select().from(goalsCycle)
    .where(and(eq(goalsCycle.organizationId, ctx.organization.id), eq(goalsCycle.state, 'open'), sql`${goalsCycle.endsOn} >= ${on}`))
    .orderBy(goalsCycle.startsOn, goalsCycle.code);
  return {
    owned: cards.filter(mine),
    involved: cards.filter(card => !mine(card)),
    relationships,
    cycles: await cycleViews(ctx, open),
  };
});

export const goal = defineQuery('goals.goal', async (ctx, input: { goalId: Id }) => {
  requireGoalsUser(ctx);
  return goalDetailOf(ctx, input.goalId);
});

export const collectiveGoals = defineQuery('goals.collectiveGoals', async (ctx, input: { cycleId: Id; unitId?: Id | null }): Promise<GoalCard[]> => {
  requireGoalsUser(ctx);
  await requireCycle(ctx, input.cycleId);
  return cardsIn(ctx, { kind: 'collective', cycleId: input.cycleId, unitId: input.unitId ?? null });
});

export const personGoals = defineQuery('goals.personGoals', async (ctx, input: { personId: Id }): Promise<GoalCard[]> => {
  requireGoalsUser(ctx);
  return cardsIn(ctx, { kind: 'person', personId: input.personId });
});

/** Whether the viewer sees any goal of a Person: what lists the Person Record tab. */
export async function seesGoalsOf(ctx: OperationContext, personId: Id): Promise<boolean> {
  if (!ctx.can(GOALS_USE) && !ctx.can(GOALS_MANAGE)) return false;
  const [found] = await ctx.tx.select({ id: goalsGoal.id }).from(goalsGoal).where(await visibleGoalsWhere(ctx, { kind: 'person', personId })).limit(1);
  return found !== undefined;
}

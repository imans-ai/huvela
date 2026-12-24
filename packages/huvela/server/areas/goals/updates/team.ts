/**
 * The manager's and the worklist's reads:
 *
 * - `teamGoals(ctx, { cycleId? })`: one row per current report (the viewer's direct reports today:
 *   a former manager keeps nothing), with their goals in open cycles as the visibility rule gives
 *   them, what needs attention (manager changed, stale, at risk or off track, no plan, nothing
 *   declared yet) and the date of their last update; ordered by what needs action, never by
 *   progress. Also the collective goals the viewer is Accountable for, and the open cycles.
 * - `attention(ctx, { cycleId? })`: the viewer's worklist, computed at read time from the goals,
 *   `people` and `org` as of today: updates owed and stale goals of their own (as owner,
 *   Accountable or Reporter), hand-over notes they may still leave, goals to review after a change
 *   of manager, collective goals whose Accountable is vacant or whose unit closed, and Key Results
 *   whose Reporter left. Nothing is moved, cancelled or re-owned by itself.
 *
 * No ranking, no score, no attainment in a row; counts carry no figure of anyone's progress.
 */
import { and, eq, inArray, ne } from 'drizzle-orm';
import { getUnit } from '../../org';
import { accessContext } from '../../../kernel/access';
import { type OperationContext, defineQuery } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import { people } from '../../../kernel/people-port';
import { LocalDate, TimeZone, today } from '../../../kernel/time';
import { type CycleView, cycleViews } from '../cycles/cycles';
import { GOALS_USE, noPermission } from '../cycles/kinds';
import { hasPerformanceTrait } from '../cycles/scope';
import { goalsCycle } from '../cycles/schema';
import { goalsGoal, goalsKeyResult } from '../plans/schema';
import { type GoalCard, goalCards } from '../plans/views';
import { visibleGoals } from '../plans/visibility';
import { type TeamFlag, orderTeam } from './domain/team';
import { openHandovers } from './handover';
import { HANDOVER_DAYS } from './kinds';
import { dutiesOf } from './reminders';

export interface TeamRow {
  readonly relationshipId: Id;
  readonly personId: Id;
  readonly name: string | null;
  readonly flags: readonly TeamFlag[];
  readonly goals: readonly GoalCard[];
  readonly counts: { readonly active: number; readonly drafts: number; readonly stale: number; readonly atRisk: number; readonly notReported: number };
  readonly lastUpdateOn: LocalDate | null;
}

export interface TeamGoals {
  readonly rows: readonly TeamRow[];
  /** Collective goals the viewer is Accountable for. */
  readonly accountable: readonly GoalCard[];
  readonly cycles: readonly CycleView[];
}

function requireUser(ctx: OperationContext): void {
  if (!ctx.can(GOALS_USE)) throw noPermission(GOALS_USE);
}

const OPEN_STATES = ['draft', 'proposed', 'active'] as const;

/** Whether a relationship's manager 30 days ago was someone else than today's (a change inside the relationship). */
async function managerChanged(ctx: OperationContext, relationshipId: Id, on: LocalDate): Promise<boolean> {
  const before = LocalDate.addDays(on, -HANDOVER_DAYS);
  const facts = await people(ctx).employment(ctx, { relationshipId });
  if (!facts || LocalDate.isAfter(facts.start, before)) return false;
  const [then, now] = await Promise.all([
    people(ctx).managerOf(ctx, { relationshipId, on: before }),
    people(ctx).managerOf(ctx, { relationshipId, on }),
  ]);
  return then.relationshipId !== null && now.relationshipId !== null && then.relationshipId !== now.relationshipId;
}

/** The open cycles, for the switcher. */
async function openCycles(ctx: OperationContext): Promise<CycleView[]> {
  const rows = await ctx.tx.select().from(goalsCycle).where(and(eq(goalsCycle.organizationId, ctx.organization.id), eq(goalsCycle.state, 'open')))
    .orderBy(goalsCycle.startsOn, goalsCycle.code);
  return cycleViews(ctx, rows);
}

/** The goals of some relationships in open cycles (one when given), as the visibility rule gives them to the viewer. */
async function cardsOwnedBy(ctx: OperationContext, relationshipIds: readonly Id[], cycleId: Id | null): Promise<GoalCard[]> {
  if (relationshipIds.length === 0) return [];
  const ids = await ctx.tx.select({ id: goalsGoal.id }).from(goalsGoal)
    .innerJoin(goalsCycle, and(eq(goalsCycle.organizationId, goalsGoal.organizationId), eq(goalsCycle.id, goalsGoal.cycleId)))
    .where(and(
      eq(goalsGoal.organizationId, ctx.organization.id),
      inArray(goalsGoal.ownerRelationshipId, [...relationshipIds]),
      inArray(goalsGoal.state, [...OPEN_STATES]),
      eq(goalsCycle.state, 'open'),
      cycleId ? eq(goalsGoal.cycleId, cycleId) : undefined,
    ));
  if (ids.length === 0) return [];
  return goalCards(ctx, await visibleGoals(ctx, { kind: 'goals', goalIds: ids.map(row => row.id) }));
}

export const teamGoals = defineQuery('goals.teamGoals', async (ctx, input: { cycleId?: Id | null }): Promise<TeamGoals> => {
  requireUser(ctx);
  const viewer = await accessContext(ctx);
  const on = today(ctx.clock, TimeZone.utc);
  const reports = new Set<Id>();
  for (const managerRelationshipId of viewer.relationshipIds) {
    for (const report of await people(ctx).reports(ctx, { managerRelationshipId, on, depth: 1 })) {
      if (!viewer.relationshipIds.includes(report)) reports.add(report);
    }
  }
  const cycles = await openCycles(ctx);
  const cards = await cardsOwnedBy(ctx, [...reports], input.cycleId ?? null);
  const personOf = new Map<Id, Id>();
  for (const relationshipId of reports) {
    const facts = await people(ctx).employment(ctx, { relationshipId });
    if (facts) personOf.set(relationshipId, facts.personId);
  }
  const personIds = [...new Set(personOf.values())];
  const names = personIds.length > 0 ? await people(ctx).displayNames(ctx, { personIds, purpose: 'everyday' }) : new Map<Id, string>();
  const sortNames = personIds.length > 0 ? await people(ctx).displayNames(ctx, { personIds, purpose: 'sort' }) : new Map<Id, string>();
  const rows: (TeamRow & { sortName: string })[] = [];
  for (const [relationshipId, personId] of personOf) {
    const goals = cards.filter(card => card.owner.relationshipId === relationshipId);
    const active = goals.filter(card => card.state === 'active');
    const counts = {
      active: active.length,
      drafts: goals.filter(card => card.state === 'draft' || card.state === 'proposed').length,
      stale: active.filter(card => card.stale).length,
      atRisk: active.filter(card => card.status === 'at_risk' || card.status === 'off_track').length,
      notReported: active.filter(card => card.status === 'not_reported').length,
    };
    const flags: TeamFlag[] = [];
    if (await managerChanged(ctx, relationshipId, on)) flags.push('manager_changed');
    if (counts.stale > 0) flags.push('stale');
    if (counts.atRisk > 0) flags.push('at_risk');
    if (goals.length === 0 && cycles.length > 0 && await hasPerformanceTrait(ctx, relationshipId, on)) flags.push('no_plan');
    if (counts.notReported > 0) flags.push('not_reported');
    const lastUpdateOn = goals.reduce<LocalDate | null>((latest, card) => (card.lastUpdateOn === null ? latest : latest === null ? card.lastUpdateOn : LocalDate.max(latest, card.lastUpdateOn)), null);
    rows.push({ relationshipId, personId, name: names.get(personId) ?? null, sortName: sortNames.get(personId) ?? names.get(personId) ?? '', flags, goals, counts, lastUpdateOn });
  }
  const mine = await visibleGoals(ctx, { kind: 'mine', cycleId: input.cycleId ?? null });
  const accountable = await goalCards(ctx, mine.filter(goal => goal.row.ownerKind !== 'relationship' && goal.row.accountablePersonId === viewer.personId && goal.row.state !== 'cancelled'));
  return {
    rows: orderTeam(rows).map(({ sortName: _sortName, ...row }) => row),
    accountable,
    cycles,
  };
});

export const ATTENTION_KINDS = ['update_due', 'stale', 'handover_note', 'review_after_change', 'accountable_vacant', 'unit_closed', 'reporter_gone'] as const;
export type AttentionKind = (typeof ATTENTION_KINDS)[number];

export interface AttentionRow {
  readonly kind: AttentionKind;
  readonly goalId: Id;
  /** The goal's title as the viewer may read it. */
  readonly title: string;
  /** Whose goal: the owner's name or unit, as the card says it. */
  readonly ownerLabel: string | null;
  /** The last day the row's action is open, where it has one (a hand-over note). */
  readonly until: LocalDate | null;
  /** For an update owed: whether the viewer answers as the owner (or Accountable) or as a Reporter. */
  readonly as: 'owner' | 'reporter' | null;
}

const row = (kind: AttentionKind, card: GoalCard, until: LocalDate | null = null, as: AttentionRow['as'] = null): AttentionRow =>
  ({ kind, goalId: card.id, title: card.title, ownerLabel: card.owner.label, until, as });

export const attention = defineQuery('goals.attention', async (ctx, input: { cycleId?: Id | null }): Promise<AttentionRow[]> => {
  requireUser(ctx);
  const viewer = await accessContext(ctx);
  const on = today(ctx.clock, TimeZone.utc);
  const out: AttentionRow[] = [];
  const inCycle = (card: GoalCard) => !input.cycleId || card.cycle.id === input.cycleId;

  // What the viewer owes in updates, as owner, Accountable or Reporter.
  if (viewer.personId !== null) {
    const duties = await dutiesOf(ctx, viewer.personId);
    const cards = duties.length === 0 ? [] : await goalCards(ctx, await visibleGoals(ctx, { kind: 'goals', goalIds: duties.map(duty => duty.goalId) }));
    for (const duty of duties) {
      const card = cards.find(item => item.id === duty.goalId);
      if (!card || !inCycle(card)) continue;
      if (duty.stale) out.push(row('stale', card, null, duty.as));
      else if (duty.owed) out.push(row('update_due', card, null, duty.as));
    }
  }

  // Hand-over notes a previous manager may still leave.
  for (const open of await openHandovers(ctx)) {
    const names = await people(ctx).displayNames(ctx, { personIds: [open.ownerPersonId], purpose: 'everyday' });
    out.push({ kind: 'handover_note', goalId: open.goalId, title: open.title, ownerLabel: names.get(open.ownerPersonId) ?? null, until: open.until, as: null });
  }

  // Goals to review after a change of manager: the new manager's reports' and the viewer's own.
  const changed: Id[] = [];
  for (const managerRelationshipId of viewer.relationshipIds) {
    for (const report of await people(ctx).reports(ctx, { managerRelationshipId, on, depth: 1 })) {
      if (await managerChanged(ctx, report, on)) changed.push(report);
    }
    if (await managerChanged(ctx, managerRelationshipId, on)) changed.push(managerRelationshipId);
  }
  for (const card of await cardsOwnedBy(ctx, changed, input.cycleId ?? null)) {
    if (card.view === 'full' && card.state === 'active') out.push(row('review_after_change', card));
  }

  // Collective goals: a vacant Accountable, a closed unit, for the unit's head, the Accountable and Stewards.
  const collectiveIds = await ctx.tx.select({ id: goalsGoal.id }).from(goalsGoal)
    .innerJoin(goalsCycle, and(eq(goalsCycle.organizationId, goalsGoal.organizationId), eq(goalsCycle.id, goalsGoal.cycleId)))
    .where(and(eq(goalsGoal.organizationId, ctx.organization.id), ne(goalsGoal.ownerKind, 'relationship'), eq(goalsGoal.state, 'active'), eq(goalsCycle.state, 'open')));
  const collective = collectiveIds.length === 0 ? [] : await visibleGoals(ctx, { kind: 'goals', goalIds: collectiveIds.map(item => item.id) });
  const answerable = collective.filter(goal => goal.readers.includes('steward') || goal.readers.includes('accountable') || goal.readers.includes('unit_member'));
  const collectiveCards = await goalCards(ctx, answerable);
  for (const goal of answerable) {
    const card = collectiveCards.find(item => item.id === goal.row.id);
    if (!card || !inCycle(card)) continue;
    const steward = goal.readers.includes('steward');
    const accountableId = goal.row.accountableRelationshipId;
    let head: Id | null = null;
    let closed = false;
    if (goal.row.ownerUnitId) {
      head = await people(ctx).unitHead(ctx, { unitId: goal.row.ownerUnitId, on });
      const unit = await getUnit(ctx, { id: goal.row.ownerUnitId, on }).catch(() => null);
      closed = !unit?.node;
    }
    const isHead = head !== null && viewer.relationshipIds.includes(head);
    const accountableInForce = accountableId !== null && (await people(ctx).relationshipFacts(ctx, { on, relationshipIds: [accountableId] })).length > 0;
    const vacant = !accountableInForce || (goal.row.ownerUnitId !== null && head !== accountableId);
    if (vacant && (steward || isHead)) out.push(row('accountable_vacant', card));
    if (closed && (steward || goal.readers.includes('accountable'))) out.push(row('unit_closed', card));
  }

  // Key Results whose Reporter left, on goals the viewer answers for.
  const ownIds = (await visibleGoals(ctx, { kind: 'mine', cycleId: input.cycleId ?? null }))
    .filter(goal => goal.view === 'full' && goal.row.state === 'active' && (goal.readers.includes('owner') || goal.readers.includes('accountable')))
    .map(goal => goal.row.id);
  if (ownIds.length > 0) {
    const lines = await ctx.tx.select({ goalId: goalsKeyResult.goalId, reporter: goalsKeyResult.reporterRelationshipId }).from(goalsKeyResult)
      .where(and(eq(goalsKeyResult.organizationId, ctx.organization.id), inArray(goalsKeyResult.goalId, ownIds), eq(goalsKeyResult.state, 'active')));
    const gone = new Set<Id>();
    for (const line of lines) {
      if (line.reporter && (await people(ctx).relationshipFacts(ctx, { on, relationshipIds: [line.reporter] })).length === 0) gone.add(line.goalId);
    }
    if (gone.size > 0) {
      for (const card of await goalCards(ctx, await visibleGoals(ctx, { kind: 'goals', goalIds: [...gone] }))) out.push(row('reporter_gone', card));
    }
  }
  return out;
});

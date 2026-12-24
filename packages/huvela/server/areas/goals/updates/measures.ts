/**
 * What the Goal Updates of some goals say: the Readings of each Key Result that still stand, the
 * declared status, the date of the last update, whether an update is owed in the current slot and
 * whether the goal is Stale. The plans group's cards and detail, My team, the worklists, the Home
 * cards and the reminders all read it from here.
 *
 * Hidden: corrections (a superseded update and its Readings no longer count, and stay in the
 * history), the order of Readings of the same day, the cycle's cadence, grace period and time
 * zone, the owner's relationship ending, and the absence overlay: a slot the owner (or the
 * Accountable of a collective goal) was away for all of is not expected.
 */
import { and, asc, eq, inArray, lte } from 'drizzle-orm';
import { absenceOverlays } from '../../people';
import type { OperationContext } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import { people } from '../../../kernel/people-port';
import { LocalDate } from '../../../kernel/time';
import { type CycleRow, cycleToday } from '../cycles/cycles';
import { DEFAULT_SETTINGS } from '../cycles/domain/cycle';
import { goalsCycle } from '../cycles/schema';
import type { GoalStatus, GoalState } from '../plans/domain/model';
import type { ProgressReading } from '../plans/domain/progress';
import { type AwayInterval, type CadenceInput, type Slot, currentSlot, declaredSince, fullyAway, isStale, lapsedSlots } from './domain/cadence';
import { goalsReading, goalsUpdate } from './schema';

/** The columns of a goal the measures read. */
export interface MeasuredGoal {
  readonly id: Id;
  readonly cycleId: Id;
  readonly state: GoalState;
  readonly ownerRelationshipId: Id | null;
  readonly accountableRelationshipId: Id | null;
  readonly startsOn: LocalDate;
  readonly dueOn: LocalDate;
  readonly activatedOn: LocalDate | null;
}

export interface GoalMeasures {
  /** The standing Readings of each Key Result, in order of `asOf`. */
  readonly readingsOf: (keyResultId: Id) => readonly (ProgressReading & { readonly id: Id; readonly updateId: Id })[];
  /** The status of the last standing update that declared one; `not_reported` before the first. */
  readonly status: GoalStatus;
  readonly lastUpdateOn: LocalDate | null;
  /** The slot updates are expected in today, while the goal is active and the cycle has a cadence. */
  readonly slot: Slot | null;
  /** Whether the owner (or Accountable) owes an update in the current slot. */
  readonly owed: boolean;
  readonly stale: boolean;
  /** The goal's cadence, or `null` when nothing is expected of it (not active, no cadence, cycle closed). */
  readonly cadence: CadenceInput | null;
}

const NOTHING: GoalMeasures = { readingsOf: () => [], status: 'not_reported', lastUpdateOn: null, slot: null, owed: false, stale: false, cadence: null };

/** The days the absence overlay says a relationship is away, from a date, as one or more intervals covering a slot. */
async function absencesIn(ctx: OperationContext, relationshipId: Id, slot: Slot): Promise<AwayInterval[]> {
  const out: AwayInterval[] = [];
  let cursor = slot.start;
  while (!LocalDate.isAfter(cursor, slot.end)) {
    let found: AwayInterval | null = null;
    for (const overlay of absenceOverlays()) {
      const absence = (await overlay.away(ctx, { relationshipIds: [relationshipId], date: cursor })).get(relationshipId);
      if (absence?.coverage === 'full_day') {
        found = { from: absence.from, to: absence.to };
        break;
      }
    }
    if (!found) break;
    out.push(found);
    if (found.to === null) break;
    cursor = LocalDate.addDays(found.to, 1);
  }
  return out;
}

/** The cadence of a goal, or `null` when nothing is expected of it. */
async function cadenceOf(ctx: OperationContext, goal: MeasuredGoal, cycle: CycleRow, ends: ReadonlyMap<Id, LocalDate | null>): Promise<CadenceInput | null> {
  const settings = { ...DEFAULT_SETTINGS, ...cycle.settings };
  if (goal.state !== 'active' || cycle.state !== 'open' || settings.updateCadence === 'none') return null;
  const subject = goal.ownerRelationshipId ?? goal.accountableRelationshipId;
  const end = subject ? ends.get(subject) ?? null : null;
  let until = LocalDate.min(goal.dueOn, cycle.endsOn);
  if (end) until = LocalDate.min(until, end);
  return {
    cadence: settings.updateCadence,
    graceDays: settings.graceDays,
    anchor: cycle.startsOn,
    from: LocalDate.max(goal.activatedOn ?? goal.startsOn, goal.startsOn),
    until,
    today: cycleToday(ctx, cycle),
  };
}

/** The measures of some goals, reading their cycles. */
export async function measure(ctx: OperationContext, goals: readonly MeasuredGoal[]): Promise<{ measures: Map<Id, GoalMeasures>; cycles: Map<Id, CycleRow> }> {
  const cycleIds = [...new Set(goals.map(goal => goal.cycleId))];
  const rows = cycleIds.length === 0
    ? []
    : await ctx.tx.select().from(goalsCycle).where(and(eq(goalsCycle.organizationId, ctx.organization.id), inArray(goalsCycle.id, cycleIds)));
  const cycles = new Map(rows.map(row => [row.id, row]));
  return { measures: await goalMeasures(ctx, goals, cycles), cycles };
}

/** The measures of some goals, each with its cycle. */
export async function goalMeasures(ctx: OperationContext, goals: readonly MeasuredGoal[], cycles: ReadonlyMap<Id, CycleRow>, through?: LocalDate): Promise<Map<Id, GoalMeasures>> {
  const out = new Map<Id, GoalMeasures>();
  if (goals.length === 0) return out;
  const ids = goals.map(goal => goal.id);
  const updates = await ctx.tx.select({
    id: goalsUpdate.id,
    goalId: goalsUpdate.goalId,
    asOf: goalsUpdate.asOf,
    status: goalsUpdate.status,
    supersedes: goalsUpdate.supersedesUpdateId,
  }).from(goalsUpdate)
    .where(and(eq(goalsUpdate.organizationId, ctx.organization.id), inArray(goalsUpdate.goalId, ids), through ? lte(goalsUpdate.asOf, through) : undefined))
    .orderBy(asc(goalsUpdate.asOf), asc(goalsUpdate.recordedAt), asc(goalsUpdate.id));
  const superseded = new Set(updates.flatMap(row => (row.supersedes ? [row.supersedes] : [])));
  const standing = updates.filter(row => !superseded.has(row.id));
  const standingIds = new Set(standing.map(row => row.id));
  const order = new Map(standing.map((row, position) => [row.id, position]));
  const readings = (await ctx.tx.select().from(goalsReading)
    .where(and(eq(goalsReading.organizationId, ctx.organization.id), inArray(goalsReading.goalId, ids))))
    .filter(row => standingIds.has(row.updateId))
    .sort((a, b) => LocalDate.compare(a.asOf, b.asOf) || (order.get(a.updateId) ?? 0) - (order.get(b.updateId) ?? 0));

  const subjects = [...new Set(goals.flatMap(goal => [goal.ownerRelationshipId ?? goal.accountableRelationshipId].filter((id): id is Id => id !== null)))];
  const ends = new Map<Id, LocalDate | null>();
  for (const relationshipId of subjects) ends.set(relationshipId, (await people(ctx).employment(ctx, { relationshipId }))?.end ?? null);

  for (const goal of goals) {
    const cycle = cycles.get(goal.cycleId);
    if (!cycle) {
      out.set(goal.id, NOTHING);
      continue;
    }
    const mine = standing.filter(row => row.goalId === goal.id);
    const declared = mine.filter(row => row.status !== null);
    const statusDates = declared.map(row => row.asOf);
    const byLine = new Map<Id, (ProgressReading & { id: Id; updateId: Id })[]>();
    for (const row of readings) {
      if (row.goalId !== goal.id) continue;
      byLine.set(row.keyResultId, [...(byLine.get(row.keyResultId) ?? []), { id: row.id, asOf: row.asOf, value: row.value, milestonesDone: row.milestonesDone, done: row.done, updateId: row.updateId }]);
    }
    const cadence = await cadenceOf(ctx, goal, cycle, ends);
    let stale = false;
    let slot: Slot | null = null;
    if (cadence) {
      slot = currentSlot(cadence);
      const lapsed = lapsedSlots(cadence);
      const subject = goal.ownerRelationshipId ?? goal.accountableRelationshipId;
      // The slots the owner was away for, walking back from the latest until one they were not.
      const away = new Set<LocalDate>();
      if (subject) {
        for (let index = lapsed.length - 1; index >= 0; index -= 1) {
          const candidate = lapsed[index]!;
          if (!fullyAway(candidate, await absencesIn(ctx, subject, candidate))) break;
          away.add(candidate.start);
        }
      }
      stale = isStale(lapsed, statusDates, candidate => away.has(candidate.start));
    }
    out.set(goal.id, {
      readingsOf: keyResultId => byLine.get(keyResultId) ?? [],
      status: declared.at(-1)?.status ?? 'not_reported',
      lastUpdateOn: mine.reduce<LocalDate | null>((latest, row) => (latest === null ? row.asOf : LocalDate.max(latest, row.asOf)), null),
      slot,
      owed: slot !== null && !declaredSince(slot, statusDates),
      stale,
      cadence,
    });
  }
  return out;
}

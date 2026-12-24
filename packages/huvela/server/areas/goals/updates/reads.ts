/**
 * The Goal Updates of one goal as the viewer sees it: `goalUpdates(ctx, { goalId })`, newest first,
 * with the corrections linked both ways, the hand-over notes, the declared status, Stale and what
 * is owed now, and what the viewer may post.
 *
 * Through the area's one visibility rule: a goal the viewer does not see is not found. The
 * colleague projection of an `organization`-visible person goal carries the status and the
 * Readings until the cycle reaches closing, then nothing; never the notes, the evidence, who wrote
 * them, the hand-over notes or what the viewer may do.
 */
import { and, desc, eq, inArray } from 'drizzle-orm';
import { type OperationContext, defineQuery } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import { people } from '../../../kernel/people-port';
import type { Instant, LocalDate } from '../../../kernel/time';
import { phaseToday, requireCycle } from '../cycles/cycles';
import { GOALS_MANAGE, GOALS_USE, noPermission, notFound } from '../cycles/kinds';
import { findGoal } from '../plans/goals';
import type { GoalStatus } from '../plans/domain/model';
import { colleagueProjection } from '../plans/domain/visibility';
import { goalsKeyResult } from '../plans/schema';
import { visibleGoals } from '../plans/visibility';
import type { Slot } from './domain/cadence';
import type { DeclaredStatus } from './domain/update';
import { measure } from './measures';
import { goalsHandoverNote, goalsReading, goalsUpdate, goalsUpdateEvidence } from './schema';
import { writerOf } from './updates';

export interface PersonName {
  readonly personId: Id;
  readonly name: string | null;
}

export interface ReadingView {
  readonly keyResultId: Id;
  readonly value: string | null;
  readonly milestonesDone: readonly string[] | null;
  readonly done: boolean | null;
}

export interface UpdateView {
  readonly id: Id;
  readonly asOf: LocalDate;
  readonly recordedAt: Instant;
  /** `null` in the colleague projection. */
  readonly author: PersonName | null;
  /** The owner it was recorded for, when someone else recorded it; `null` in the colleague projection. */
  readonly onBehalfOf: PersonName | null;
  readonly status: DeclaredStatus | null;
  /** `null` in the colleague projection. */
  readonly note: { readonly progress: string | null; readonly obstacles: string | null; readonly nextSteps: string | null } | null;
  /** `null` in the colleague projection once the cycle is closing. */
  readonly readings: readonly ReadingView[] | null;
  /** `null` in the colleague projection. */
  readonly evidence: readonly { readonly url: string; readonly label: string | null }[] | null;
  readonly supersedesId: Id | null;
  readonly supersededById: Id | null;
  /** The reason of a correction; `null` in the colleague projection. */
  readonly reason: string | null;
  readonly canCorrect: boolean;
}

export interface HandoverNoteView {
  readonly id: Id;
  readonly author: PersonName;
  readonly text: string;
  readonly recordedAt: Instant;
}

export interface GoalUpdatesView {
  readonly goalId: Id;
  readonly view: 'full' | 'colleague';
  readonly status: GoalStatus | null;
  readonly lastUpdateOn: LocalDate | null;
  readonly stale: boolean;
  readonly owed: boolean;
  readonly slot: Slot | null;
  readonly updates: readonly UpdateView[];
  readonly handoverNotes: readonly HandoverNoteView[];
  /** What the viewer may post: nothing, Readings of some lines, or everything (the status only when `declareStatus`). */
  readonly can: {
    readonly post: boolean;
    readonly declareStatus: boolean;
    readonly note: boolean;
    readonly onBehalf: boolean;
    readonly keyResultIds: readonly Id[];
  };
}

const NOTHING_TO_DO: GoalUpdatesView['can'] = { post: false, declareStatus: false, note: false, onBehalf: false, keyResultIds: [] };

async function namesOf(ctx: OperationContext, personIds: readonly (Id | null)[]): Promise<(personId: Id | null) => PersonName | null> {
  const ids = [...new Set(personIds.filter((id): id is Id => id !== null))];
  const names = ids.length > 0 ? await people(ctx).displayNames(ctx, { personIds: ids, purpose: 'everyday' }) : new Map<Id, string>();
  return personId => (personId ? { personId, name: names.get(personId) ?? null } : null);
}

/** The updates of a goal the viewer sees; `not_found` otherwise. */
export async function goalUpdatesOf(ctx: OperationContext, goalId: Id): Promise<GoalUpdatesView> {
  const [seen] = await visibleGoals(ctx, { kind: 'goal', goalId });
  const goal = seen ? await findGoal(ctx, goalId) : null;
  if (!seen || !goal) throw notFound('goal');
  const cycle = await requireCycle(ctx, goal.cycleId);
  const colleague = seen.view === 'colleague';
  const showReadings = !colleague || colleagueProjection(phaseToday(ctx, cycle)) === 'progress';
  const { measures } = await measure(ctx, [goal]);
  const measured = measures.get(goal.id)!;

  const rows = await ctx.tx.select().from(goalsUpdate)
    .where(and(eq(goalsUpdate.organizationId, ctx.organization.id), eq(goalsUpdate.goalId, goal.id)))
    .orderBy(desc(goalsUpdate.asOf), desc(goalsUpdate.recordedAt), desc(goalsUpdate.id));
  const ids = rows.map(row => row.id);
  const readings = ids.length === 0 ? [] : await ctx.tx.select().from(goalsReading).where(and(eq(goalsReading.organizationId, ctx.organization.id), inArray(goalsReading.updateId, ids)));
  const links = ids.length === 0 || colleague ? [] : await ctx.tx.select().from(goalsUpdateEvidence).where(and(eq(goalsUpdateEvidence.organizationId, ctx.organization.id), inArray(goalsUpdateEvidence.updateId, ids)));
  const notes = colleague ? [] : await ctx.tx.select().from(goalsHandoverNote).where(and(eq(goalsHandoverNote.organizationId, ctx.organization.id), eq(goalsHandoverNote.goalId, goal.id)));
  const name = await namesOf(ctx, [...rows.flatMap(row => [row.authorPersonId, row.onBehalfOfPersonId]), ...notes.map(note => note.authorPersonId)]);
  const supersededBy = new Map(rows.flatMap(row => (row.supersedesUpdateId ? [[row.supersedesUpdateId, row.id] as const] : [])));

  let can = NOTHING_TO_DO;
  let writerPersonId: Id | null = null;
  if (!colleague && goal.state === 'active') {
    const writer = await writerOf(ctx, goal, cycle).catch(() => null);
    if (writer) {
      writerPersonId = writer.personId;
      const lines = await ctx.tx.select({ id: goalsKeyResult.id, reporterPersonId: goalsKeyResult.reporterPersonId }).from(goalsKeyResult)
        .where(and(eq(goalsKeyResult.organizationId, ctx.organization.id), eq(goalsKeyResult.goalId, goal.id), eq(goalsKeyResult.state, 'active'), eq(goalsKeyResult.source, 'update')));
      const rights = writer.rights;
      can = {
        post: true,
        declareStatus: rights.as === 'owner' || (rights.as === 'on_behalf' && rights.mayDeclareStatus),
        note: rights.as !== 'reporter',
        onBehalf: rights.as === 'on_behalf',
        keyResultIds: lines.filter(line => rights.as !== 'reporter' || line.reporterPersonId === writer.personId).map(line => line.id),
      };
    }
  }

  return {
    goalId: goal.id,
    view: seen.view,
    status: showReadings ? measured.status : null,
    lastUpdateOn: colleague ? null : measured.lastUpdateOn,
    stale: colleague ? false : measured.stale,
    owed: colleague ? false : measured.owed,
    slot: colleague ? null : measured.slot,
    updates: rows.map(row => ({
      id: row.id,
      asOf: row.asOf,
      recordedAt: row.recordedAt,
      author: colleague ? null : name(row.authorPersonId),
      onBehalfOf: colleague ? null : name(row.onBehalfOfPersonId),
      status: showReadings ? row.status : null,
      note: colleague ? null : { progress: row.noteProgress, obstacles: row.noteObstacles, nextSteps: row.noteNext },
      readings: showReadings
        ? readings.filter(reading => reading.updateId === row.id).map(reading => ({ keyResultId: reading.keyResultId, value: reading.value, milestonesDone: reading.milestonesDone, done: reading.done }))
        : null,
      evidence: colleague ? null : links.filter(link => link.updateId === row.id).map(link => ({ url: link.url, label: link.label })),
      supersedesId: row.supersedesUpdateId,
      supersededById: supersededBy.get(row.id) ?? null,
      reason: colleague ? null : row.reason,
      canCorrect: can.post && writerPersonId !== null && row.authorPersonId === writerPersonId && !supersededBy.has(row.id),
    })),
    handoverNotes: notes.map(note => ({ id: note.id, author: name(note.authorPersonId)!, text: note.text, recordedAt: note.recordedAt })),
    can,
  };
}

/** The Goal Updates of one goal as the viewer sees it. */
export const goalUpdates = defineQuery('goals.goalUpdates', async (ctx, input: { goalId: Id }): Promise<GoalUpdatesView> => {
  if (!ctx.can(GOALS_USE) && !ctx.can(GOALS_MANAGE)) throw noPermission(GOALS_USE);
  return goalUpdatesOf(ctx, input.goalId);
});

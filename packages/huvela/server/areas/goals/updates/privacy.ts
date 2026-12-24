/**
 * Processing Registry declarations of operation group `updates` of the `goals` area. Spread into
 * the area's `privacy.ts`.
 *
 * - `goals.goal_updates`: Goal Updates of goals, their Readings, notes in three parts, evidence
 *   links and hand-over notes (Data Class `performance` about a person goal; business records with
 *   their authors about a collective goal). Suggested basis: legitimate interest in managing agreed
 *   objectives (pending validation). The log's default for narrative is two years after the cycle
 *   is sealed; until a pack carries that period, it is kept with the personnel record
 *   (`labour.records`). The export returns the updates of the Person's own goals, the ones they
 *   wrote on other goals with only that goal's title, and the hand-over notes they wrote or that
 *   were left on their goals. No erase handler: a request to erase during employment is an
 *   objection decided by a person.
 */
import { and, eq, inArray, or } from 'drizzle-orm';
import type { ProcessingDeclaration } from '../../../db/schema/columns';
import type { OperationContext } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import { goalsGoal } from '../plans/schema';
import { goalsHandoverNote, goalsReading, goalsUpdate, goalsUpdateEvidence } from './schema';

/** What the area holds about a Person in Goal Updates, for an access request. */
export async function exportPersonUpdates(ctx: OperationContext, personId: Id): Promise<unknown> {
  const organizationId = ctx.organization.id;
  const own = (await ctx.tx.select({ id: goalsGoal.id }).from(goalsGoal).where(and(eq(goalsGoal.organizationId, organizationId), eq(goalsGoal.ownerPersonId, personId)))).map(row => row.id);
  const updates = await ctx.tx.select().from(goalsUpdate).where(and(
    eq(goalsUpdate.organizationId, organizationId),
    or(eq(goalsUpdate.authorPersonId, personId), eq(goalsUpdate.onBehalfOfPersonId, personId), own.length > 0 ? inArray(goalsUpdate.goalId, own) : undefined),
  ));
  const ids = updates.map(row => row.id);
  const readings = ids.length === 0 ? [] : await ctx.tx.select().from(goalsReading).where(and(eq(goalsReading.organizationId, organizationId), inArray(goalsReading.updateId, ids)));
  const links = ids.length === 0 ? [] : await ctx.tx.select().from(goalsUpdateEvidence).where(and(eq(goalsUpdateEvidence.organizationId, organizationId), inArray(goalsUpdateEvidence.updateId, ids)));
  const notes = await ctx.tx.select().from(goalsHandoverNote).where(and(
    eq(goalsHandoverNote.organizationId, organizationId),
    or(eq(goalsHandoverNote.authorPersonId, personId), own.length > 0 ? inArray(goalsHandoverNote.goalId, own) : undefined),
  ));
  const goalIds = [...new Set([...updates.map(row => row.goalId), ...notes.map(row => row.goalId)])];
  const titles = goalIds.length === 0 ? [] : await ctx.tx.select({ id: goalsGoal.id, title: goalsGoal.title }).from(goalsGoal).where(and(eq(goalsGoal.organizationId, organizationId), inArray(goalsGoal.id, goalIds)));
  const titleOf = (goalId: Id) => titles.find(row => row.id === goalId)?.title ?? null;
  const mine = (goalId: Id) => own.includes(goalId);
  return {
    updates: updates.map(row => ({
      goalId: row.goalId,
      goalTitle: titleOf(row.goalId),
      asOf: row.asOf,
      recordedAt: row.recordedAt,
      writtenByYou: row.authorPersonId === personId,
      recordedForYou: row.onBehalfOfPersonId === personId,
      status: row.status,
      note: { progress: row.noteProgress, obstacles: row.noteObstacles, nextSteps: row.noteNext },
      supersedes: row.supersedesUpdateId,
      reason: row.reason,
      readings: mine(row.goalId) || row.authorPersonId === personId
        ? readings.filter(reading => reading.updateId === row.id).map(reading => ({ keyResultId: reading.keyResultId, value: reading.value, milestonesDone: reading.milestonesDone, done: reading.done }))
        : [],
      evidence: links.filter(link => link.updateId === row.id).map(link => ({ url: link.url, label: link.label })),
    })),
    handoverNotes: notes.map(row => ({ goalId: row.goalId, goalTitle: titleOf(row.goalId), writtenByYou: row.authorPersonId === personId, recordedAt: row.recordedAt, text: row.authorPersonId === personId || mine(row.goalId) ? row.text : null })),
  };
}

export const privacy = [
  {
    activity: 'goals.goal_updates',
    purposeKey: 'huvela.goals.privacy.goal_updates',
    dataClasses: ['performance'],
    tables: [goalsUpdate, goalsReading, goalsUpdateEvidence, goalsHandoverNote],
    legalBasis: 'legitimate_interest',
    retention: 'labour.records',
    export: exportPersonUpdates,
  },
] as const satisfies readonly ProcessingDeclaration<OperationContext>[];

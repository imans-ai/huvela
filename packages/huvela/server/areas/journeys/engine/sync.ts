/**
 * How a Journey follows its Checklist (ADR 0080): the `tasks` kernel executes, and its events tell
 * this group what happened, from the composition file's subscriptions.
 *
 * - `onTaskClosed`: a Task of a Journey was completed, waived or cancelled; its item records the
 *   state (the board and the Journey view read it there).
 * - `onChecklistCompleted`: every Task is closed; an open Journey is `completed`, a `cancelling` one
 *   (its reversal Tasks closed) is `cancelled`.
 *
 * Both may run more than once for one event: they change nothing the second time.
 */
import { and, eq } from 'drizzle-orm';
import { recordAuditEvent } from '../../../kernel/audit';
import type { CommandContext } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import { publish } from '../../../kernel/outbox';
import type { ItemTaskState } from './domain/model';
import { journeyCancelled, journeyCompleted } from './events';
import { auditSubject } from './journeys';
import { journeyKind } from './kinds';
import { journeysJourney, journeysJourneyItem } from './schema';

/** Whether a Checklist event is about a Journey. */
export const isJourneyList = (data: { subjectKind: string }) => data.subjectKind === journeyKind;

export async function onTaskClosed(ctx: CommandContext, input: { journeyId: Id; taskId: Id; state: Exclude<ItemTaskState, 'open'> }): Promise<void> {
  await ctx.tx.update(journeysJourneyItem).set({ taskState: input.state, closedAt: ctx.clock.now() })
    .where(and(
      eq(journeysJourneyItem.organizationId, ctx.organization.id),
      eq(journeysJourneyItem.journeyId, input.journeyId),
      eq(journeysJourneyItem.taskId, input.taskId),
      eq(journeysJourneyItem.taskState, 'open'),
    ));
}

export async function onChecklistCompleted(ctx: CommandContext, input: { journeyId: Id }): Promise<void> {
  const [row] = await ctx.tx.select().from(journeysJourney)
    .where(and(eq(journeysJourney.organizationId, ctx.organization.id), eq(journeysJourney.id, input.journeyId)))
    .for('update');
  if (!row || (row.state !== 'open' && row.state !== 'cancelling')) return;
  const now = ctx.clock.now();
  const state = row.state === 'open' ? 'completed' : 'cancelled';
  const [after] = await ctx.tx.update(journeysJourney)
    .set(state === 'completed' ? { state, completedAt: now, version: row.version + 1 } : { state, cancelledAt: now, version: row.version + 1 })
    .where(and(eq(journeysJourney.organizationId, ctx.organization.id), eq(journeysJourney.id, row.id)))
    .returning();
  const data = { journeyId: row.id, kind: row.kind, relationshipId: row.relationshipId, triggerKind: row.triggerKind, triggerRef: row.triggerRef };
  await publish(ctx, state === 'completed' ? journeyCompleted : journeyCancelled, { subject: { kind: journeyKind, id: row.id }, legalEntityId: row.legalEntityId, data });
  await recordAuditEvent(ctx, {
    action: state === 'completed' ? 'journeys.journey.completed' : 'journeys.journey.cancelled',
    subject: auditSubject(after!),
    changes: [{ table: journeysJourney, id: row.id, fields: [{ column: journeysJourney.state, from: row.state, to: state }] }],
  });
}

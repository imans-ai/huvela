/**
 * Reactions of the `closing` group, subscribed from its `registration.ts`. Each may run more than
 * once: all are idempotent.
 *
 * - `people.movement.applied.v1` of type `termination`: the open sheet of the period containing the
 *   last day becomes the off-cycle final Time Sheet ending on that day; its hand-off is the final one.
 * - `people.movement.cancelled.v1` of type `termination`: an open final sheet goes back to its period.
 * - `people.relationship.cancelled.v1`: the relationship's open sheets are discarded.
 */
import type { CommandContext } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import type { OutboxEvent } from '../../../kernel/outbox';
import { people } from '../../../kernel/people-port';
import { discardSheets, openFinalSheet, revertFinalSheet } from './sheets';

type MovementData = {
  readonly relationshipId: Id;
  readonly type: string;
};

export async function onTermination(ctx: CommandContext, event: OutboxEvent<MovementData>): Promise<void> {
  if (event.data.type !== 'termination') return;
  const facts = await people(ctx).employment(ctx, { relationshipId: event.data.relationshipId });
  if (!facts?.end) return;
  await openFinalSheet(ctx, { relationshipId: event.data.relationshipId, lastDay: facts.end });
}

export async function onTerminationCancelled(ctx: CommandContext, event: OutboxEvent<MovementData>): Promise<void> {
  if (event.data.type !== 'termination') return;
  await revertFinalSheet(ctx, { relationshipId: event.data.relationshipId });
}

export async function onRelationshipCancelled(ctx: CommandContext, event: OutboxEvent<{ relationshipId: Id }>): Promise<void> {
  await discardSheets(ctx, event.data.relationshipId);
}

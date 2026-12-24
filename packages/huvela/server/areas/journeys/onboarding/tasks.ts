/**
 * Completing the Journey Item a record answers (ADR 0080): when the writer of a brief, a buddy or a
 * Check-in owns the item's Task, the command completes it by its record, so the manager does not
 * tick the Task again in the Inbox. Anyone else (HR writing for the manager) leaves the Task to its
 * owner, whose completion the `tasks` kernel checks against the record.
 */
import { linkedPersonOf } from '../../../kernel/access';
import { HuvelaError } from '../../../kernel/errors';
import type { CommandContext } from '../../../kernel/http';
import { completeTask } from '../../../kernel/tasks';
import { type JourneyRow, itemsOf } from '../engine/journeys';

export async function completeItemFor(ctx: CommandContext, journey: JourneyRow, actionKey: string, ref?: string): Promise<void> {
  if (journey.state !== 'open') return;
  const items = (await itemsOf(ctx, journey.id)).filter(item => item.actionKey === actionKey && item.taskState === 'open' && (ref === undefined || item.actionRef === ref));
  if (items.length === 0) return;
  const personId = await linkedPersonOf(ctx);
  const userId = ctx.actor.kind === 'user' ? ctx.actor.userId : null;
  for (const item of items) {
    const owns = item.owners.some(owner => (personId !== null && owner.personId === personId) || (userId !== null && owner.userId === userId));
    if (!owns) continue;
    try {
      await completeTask(ctx, { taskId: item.taskId });
    }
    catch (error) {
      // Refused before anything is written (a dependency still open): the owner completes it later.
      if (!(error instanceof HuvelaError) || !['domain_rule_violated', 'no_access', 'invalid_input'].includes(error.code)) throw error;
    }
  }
}

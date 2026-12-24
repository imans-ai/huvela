/**
 * The handler of `tasks.overdue`: a Task still open after its due day, in its Checklist's zone,
 * tells its owners once. It re-reads the Task, so a Task done, cancelled or moved meanwhile is left
 * alone, and so is a hidden Checklist's (its notices are scheduled when it is released); overdue
 * itself is computed when read, never stored.
 */
import type { CommandContext } from '../http';
import type { Id } from '../ids';
import { findList, findTask } from './checklists';
import { isOverdue } from './domain/checklist';
import { notifyOverdue } from './notices';

export async function remindOverdue(ctx: CommandContext, payload: { taskId: Id }): Promise<void> {
  const row = await findTask(ctx, payload.taskId);
  if (!row) return;
  const list = await findList(ctx, row.listId);
  if (!list || list.state !== 'open' || list.hidden || !isOverdue(row, ctx.clock.now(), list.timeZone)) return;
  await notifyOverdue(ctx, row.id, row.owners, `task:${row.id}:overdue:${row.dueOn}`);
}

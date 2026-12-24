/**
 * The Notifications of the tasks module, emitted inside the command that causes them:
 *
 * - `tasks.task_assigned`: a Task was assigned to you, when its Checklist starts or it is
 *   reassigned to you;
 * - `tasks.task_overdue`: a Task of yours is past its due day (from due work).
 *
 * Each links to the Task page. The subject is the Task alone (no Person anchor): the owners were
 * chosen by the area's rules whatever their population, and the Task page checks who may see it
 * when it is read.
 */
import type { CommandContext } from '../http';
import type { Id } from '../ids';
import { type Recipient, defineNotificationType, emit } from '../notifications';
import type { Owner } from './domain/checklist';
import { taskKind } from './kinds';

/** The page of a Task. */
export const taskPage = (taskId: Id | string) => `/huvela/tasks/${taskId}`;

/** The page of a Checklist. */
export const checklistPage = (listId: Id | string) => `/huvela/tasks/lists/${listId}`;

const copy = (name: string) => ({
  labelKey: `huvela.tasks.notifications.${name}.label`,
  titleKey: `huvela.tasks.notifications.${name}.title`,
  bodyKey: `huvela.tasks.notifications.${name}.body`,
  descriptionKey: `huvela.tasks.notifications.${name}.description`,
});

export const taskAssignedType = defineNotificationType({
  key: 'tasks.task_assigned',
  ...copy('task_assigned'),
  channels: ['in_app', 'email'],
  mandatory: false,
  sensitivity: 'normal',
  link: ({ subject }) => taskPage(subject.id),
});

export const taskOverdueType = defineNotificationType({
  key: 'tasks.task_overdue',
  ...copy('task_overdue'),
  channels: ['in_app', 'email'],
  mandatory: false,
  sensitivity: 'normal',
  link: ({ subject }) => taskPage(subject.id),
});

const recipientsOf = (owners: readonly Owner[]): Recipient[] =>
  owners.flatMap((owner): Recipient[] => {
    if (owner.personId) return [{ personId: owner.personId }];
    return owner.userId ? [{ userId: owner.userId }] : [];
  });

/** Tells owners a Task waits for them; `key` keeps a repeated call from notifying twice. */
export async function notifyAssigned(ctx: CommandContext, taskId: Id, owners: readonly Owner[], key: string): Promise<void> {
  const recipients = recipientsOf(owners);
  if (recipients.length === 0) return;
  await emit(ctx, { type: taskAssignedType, recipients, subject: { kind: taskKind, id: taskId }, key });
}

export async function notifyOverdue(ctx: CommandContext, taskId: Id, owners: readonly Owner[], key: string): Promise<void> {
  const recipients = recipientsOf(owners);
  if (recipients.length === 0) return;
  await emit(ctx, { type: taskOverdueType, recipients, subject: { kind: taskKind, id: taskId }, key });
}

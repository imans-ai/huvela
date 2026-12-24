/**
 * What the tasks module registers at boot, called from its composition file: its subject kinds, its
 * Notification types, the handler of its due work, its subscription to the access module's
 * break-glass event and how its Person ids move when two Persons are merged.
 */
import { breakGlassOpened } from '../access';
import { subjectKinds } from '../ids';
import { registerNotificationType } from '../notifications';
import { subscribe } from '../outbox';
import { registerMergeRepoint } from '../people-port';
import { registerWorkHandler } from '../scheduler';
import { onBreakGlassOpened } from './break-glass';
import { remindOverdue } from './overdue';
import { taskKind, taskListKind, taskTemplateVersionKind } from './kinds';
import { tasksMergeRepoint } from './merge';
import { taskAssignedType, taskOverdueType } from './notices';
import { overdueWork } from './work';

export function registerTasks(): void {
  for (const kind of [taskTemplateVersionKind, taskListKind, taskKind]) subjectKinds.register(kind, 'tasks');
  for (const type of [taskAssignedType, taskOverdueType]) registerNotificationType(type);
  registerWorkHandler(overdueWork, (ctx, work) => remindOverdue(ctx, work.payload));
  subscribe(breakGlassOpened, { name: 'tasks.breakGlassReview', handle: onBreakGlassOpened });
  registerMergeRepoint(tasksMergeRepoint);
}

/**
 * Composition registration of the `tasks` kernel module: its subject kinds, Notification types, the
 * handler of its overdue work and its subscription to the access module's break-glass event (the
 * review Task). Run once at boot by the composition root.
 */
import { registerTasks } from '../kernel/tasks';

export function register(): void {
  registerTasks();
}

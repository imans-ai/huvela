/**
 * The tasks module's due work (ADR 0012), scheduled through the scheduler when a Task with a due day
 * is created and handled from the composition file:
 *
 * - `tasks.overdue`: at the start of the day after the due day, in the Checklist's zone, the owners
 *   of a Task still open are told it is overdue. The handler re-reads the Task and does nothing when
 *   it was done or cancelled meanwhile. Overdue itself is computed when read, never stored.
 */
import { z } from 'zod';
import { Id } from '../ids';
import { defineWorkKind } from '../scheduler';

export const overdueWork = defineWorkKind('tasks.overdue', z.object({ taskId: Id.schema }));

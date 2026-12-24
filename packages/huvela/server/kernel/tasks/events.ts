/**
 * The events of the tasks module (ADR 0012), published inside the command that causes them, so the
 * area a Checklist belongs to moves its process on from its own composition file:
 *
 * - `tasks.task.completed.v1`: a Task was completed with its evidence;
 * - `tasks.task.waived.v1` and `tasks.task.cancelled.v1`: a Task was closed without being done;
 * - `tasks.taskList.completed.v1`: every Task of a Checklist is done, waived or cancelled.
 *
 * Both carry the Checklist's template key and the area's record (`subjectKind`, `subjectId`), so a
 * subscriber filters on its own records. Data holds references only.
 */
import { z } from 'zod';
import { Id } from '../ids';
import { defineEventType } from '../outbox';

const listData = { listId: Id.schema, templateKey: z.string(), subjectKind: z.string(), subjectId: Id.schema };

export const taskCompleted = defineEventType('tasks.task.completed.v1', z.object({ ...listData, taskId: Id.schema, itemKey: z.string() }));
export const taskWaived = defineEventType('tasks.task.waived.v1', z.object({ ...listData, taskId: Id.schema, itemKey: z.string() }));
export const taskCancelled = defineEventType('tasks.task.cancelled.v1', z.object({ ...listData, taskId: Id.schema, itemKey: z.string() }));
export const taskListCompleted = defineEventType('tasks.taskList.completed.v1', z.object(listData));

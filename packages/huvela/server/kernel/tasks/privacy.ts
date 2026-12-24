/**
 * The personal data the `tasks` kernel module holds, as Processing Registry declarations. Read by
 * the composition root.
 *
 * A Checklist names the Person it is about and the participants of its process; a Task names its
 * owners, who completed it and the evidence given (references to Documents, Acceptances and
 * Questionnaire admissions, and an optional confirmation note); a template version names who
 * published it. The purpose is the assigned work of the employment relationship (onboarding,
 * offboarding, reviews) with a trail of who did what (ADR 0007); the basis is the contract. A
 * completed Task is evidence for the process it belongs to, so it is kept as long as the records of
 * the relationship (`labour.records`) and has no erase handler of its own: it is never proposed for
 * disposal apart from the area's record. Not legal advice.
 */
import { and, asc, eq, or } from 'drizzle-orm';
import type { ProcessingDeclaration } from '../../db/schema/columns';
import type { OperationContext } from '../http';
import type { Id } from '../ids';
import { ownedBy, task, taskList, taskTemplateVersion } from './schema';

/** A Person's part in Checklists, for an access request: those about them and the Tasks they owned or completed. */
async function exportTasks(ctx: OperationContext, personId: Id): Promise<unknown> {
  const org = ctx.organization.id;
  const about = await ctx.tx.select({ id: taskList.id, templateKey: taskList.templateKey, anchor: taskList.anchor, state: taskList.state, startedAt: taskList.startedAt })
    .from(taskList)
    .where(and(eq(taskList.organizationId, org), eq(taskList.personId, personId)))
    .orderBy(asc(taskList.startedAt));
  const owned = ownedBy({ personId, userId: null });
  const tasks = await ctx.tx.select({
    listId: task.listId, title: task.title, state: task.state, dueOn: task.dueOn, evidence: task.evidence, completedAt: task.completedAt,
  }).from(task)
    .where(and(eq(task.organizationId, org), or(eq(task.completedByPersonId, personId), ...(owned ? [owned] : []))))
    .orderBy(asc(task.createdAt));
  return { checklists: about, tasks };
}

export const privacy = [
  {
    activity: 'tasks.assigned_work',
    purposeKey: 'huvela.tasks.privacy.assigned_work',
    dataClasses: ['directory', 'employment'],
    tables: [taskList, task, taskTemplateVersion],
    legalBasis: 'contract',
    retention: 'labour.records',
    export: exportTasks,
  },
] as const satisfies readonly ProcessingDeclaration<OperationContext>[];

/**
 * How a merge of two Persons moves the Person ids the tasks module stores: the subject anchor of a
 * Checklist, the owners of its Tasks and who completed, acted for or closed one.
 */
import { and, eq, sql } from 'drizzle-orm';
import type { CommandContext } from '../http';
import type { Id } from '../ids';
import type { MergeRepoint } from '../people-port';
import { ownedBy, task, taskList } from './schema';

async function repoint(ctx: CommandContext, input: { readonly from: Id; readonly to: Id }): Promise<void> {
  const organization = ctx.organization.id;
  await ctx.tx.update(taskList).set({ personId: input.to }).where(and(eq(taskList.organizationId, organization), eq(taskList.personId, input.from)));
  await ctx.tx.update(taskList).set({ subjectId: input.to })
    .where(and(eq(taskList.organizationId, organization), sql`${taskList.subjectKind} = 'person'`, eq(taskList.subjectId, input.from)));
  await ctx.tx.update(task).set({ completedByPersonId: input.to }).where(and(eq(task.organizationId, organization), eq(task.completedByPersonId, input.from)));
  await ctx.tx.update(task).set({ onBehalfOfPersonId: input.to }).where(and(eq(task.organizationId, organization), eq(task.onBehalfOfPersonId, input.from)));
  await ctx.tx.update(task).set({ closedByPersonId: input.to }).where(and(eq(task.organizationId, organization), eq(task.closedByPersonId, input.from)));
  // An owner list naming the absorbed Person names the survivor instead.
  await ctx.tx.update(task)
    .set({ owners: sql`(select jsonb_agg(case when owner->>'personId' = ${input.from}::text then jsonb_set(owner, '{personId}', to_jsonb(${input.to}::text)) else owner end) from jsonb_array_elements(${task.owners}) as owner)` })
    .where(and(eq(task.organizationId, organization), ownedBy({ personId: input.from, userId: null }) ?? undefined));
}

export const tasksMergeRepoint: MergeRepoint = {
  module: 'tasks',
  moves: [taskList.personId, task.completedByPersonId, task.onBehalfOfPersonId, task.closedByPersonId],
  repoint,
};

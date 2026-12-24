/**
 * What the `action-plans` kernel module registers at boot, called from its composition file: its
 * subject kinds; its reaction to the `tasks` module's completed Tasks (an action follows its Task
 * unless its Origin Kind says otherwise); and how the Person ids it keeps move when two Persons are
 * merged. Origin Kinds and action summary sources are registered by their areas.
 */
import { and, eq } from 'drizzle-orm';
import type { CommandContext } from '../http';
import { type Id, subjectKinds } from '../ids';
import { subscribe } from '../outbox';
import { type MergeRepoint, registerMergeRepoint } from '../people-port';
import { taskCompleted } from '../tasks';
import { MODULE, actionPlanActionKind, actionPlanKind } from './kinds';
import { onActionTaskCompleted } from './plans';
import { actionPlansAction, actionPlansPlan, actionPlansUpdate } from './schema';

async function repoint(ctx: CommandContext, input: { readonly from: Id; readonly to: Id }): Promise<void> {
  const organization = ctx.organization.id;
  await ctx.tx.update(actionPlansPlan).set({ ownerPersonId: input.to })
    .where(and(eq(actionPlansPlan.organizationId, organization), eq(actionPlansPlan.ownerPersonId, input.from)));
  await ctx.tx.update(actionPlansAction).set({ ownerPersonId: input.to })
    .where(and(eq(actionPlansAction.organizationId, organization), eq(actionPlansAction.ownerPersonId, input.from)));
  await ctx.tx.update(actionPlansUpdate).set({ recordedByPersonId: input.to })
    .where(and(eq(actionPlansUpdate.organizationId, organization), eq(actionPlansUpdate.recordedByPersonId, input.from)));
}

const mergeRepoint: MergeRepoint = { module: MODULE, moves: [actionPlansPlan.ownerPersonId, actionPlansAction.ownerPersonId, actionPlansUpdate.recordedByPersonId], repoint };

export function registerActionPlans(): void {
  subjectKinds.register(actionPlanKind, MODULE);
  subjectKinds.register(actionPlanActionKind, MODULE);
  subscribe(taskCompleted, {
    name: 'action-plans.actionTaskDone',
    handle: async (ctx, event) => {
      if (event.data.subjectKind === actionPlanActionKind) await onActionTaskCompleted(ctx, { actionId: event.data.subjectId, taskId: event.data.taskId });
    },
  });
  registerMergeRepoint(mergeRepoint);
}

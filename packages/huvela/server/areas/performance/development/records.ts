/**
 * The Processing Registry handlers of Development Plans: a Person's plans with their objectives and
 * actions, and the actions they own as a named mentor in other people's plans; the erase handler
 * runs only on the disposal path, for the plans placed under one Legal Entity. Internal to the
 * group.
 */
import { and, eq, inArray } from 'drizzle-orm';
import type { ErasureScope } from '../../../db/schema/columns';
import type { OperationContext } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import { performanceDevelopmentAction, performanceDevelopmentObjective, performanceDevelopmentPlan } from './schema';

const p = performanceDevelopmentPlan;
const o = performanceDevelopmentObjective;
const a = performanceDevelopmentAction;

export async function exportDevelopmentPlans(ctx: OperationContext, personId: Id): Promise<unknown> {
  const organizationId = ctx.organization.id;
  const plans = await ctx.tx.select().from(p).where(and(eq(p.organizationId, organizationId), eq(p.personId, personId)));
  const ids = plans.map(plan => plan.id);
  const objectives = ids.length === 0 ? [] : await ctx.tx.select().from(o).where(and(eq(o.organizationId, organizationId), inArray(o.planId, ids)));
  const actions = ids.length === 0 ? [] : await ctx.tx.select().from(a).where(and(eq(a.organizationId, organizationId), inArray(a.planId, ids)));
  const mentoring = await ctx.tx.select().from(a).where(and(eq(a.organizationId, organizationId), eq(a.ownerKind, 'mentor'), eq(a.ownerPersonId, personId)));
  return {
    plans: plans.map(plan => ({
      title: plan.title,
      targetOn: plan.targetOn,
      state: plan.state,
      draftedBy: plan.draftedBy,
      closedOn: plan.closedOn,
      cancelReason: plan.cancelReason,
      objectives: objectives.filter(row => row.planId === plan.id).map(row => ({ kind: row.kind, text: row.text, targetLevel: row.targetLevel, state: row.state })),
      actions: actions.filter(row => row.planId === plan.id).map(row => ({ kind: row.kind, title: row.title, dueOn: row.dueOn, state: row.state, note: row.note, link: row.link })),
    })),
    actionsAsMentor: mentoring.map(row => ({ title: row.title, dueOn: row.dueOn, state: row.state })),
  };
}

/** Deletes a Person's plans placed under one Legal Entity, with their objectives and actions (the disposal path). */
export async function eraseDevelopmentPlans(ctx: OperationContext, personId: Id, scope: ErasureScope): Promise<void> {
  const organizationId = ctx.organization.id;
  const ids = (await ctx.tx.select({ id: p.id }).from(p)
    .where(and(eq(p.organizationId, organizationId), eq(p.personId, personId), eq(p.legalEntityId, scope.legalEntityId))))
    .map(row => row.id);
  if (ids.length === 0) return;
  await ctx.tx.delete(a).where(and(eq(a.organizationId, organizationId), inArray(a.planId, ids)));
  await ctx.tx.delete(o).where(and(eq(o.organizationId, organizationId), inArray(o.planId, ids)));
  await ctx.tx.delete(p).where(and(eq(p.organizationId, organizationId), inArray(p.id, ids)));
}

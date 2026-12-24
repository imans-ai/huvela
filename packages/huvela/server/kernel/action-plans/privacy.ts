/**
 * The personal data the `action-plans` kernel module holds, as Processing Registry declarations.
 * Read by the composition root.
 *
 * An Action Plan names its owner; each action names its owner; a Plan Update names who recorded it;
 * the title, the actions, the notes and the reasons are free text, which the screens ask not to
 * describe individuals. The purpose is following up what an Organization committed to do about a
 * finding (a survey's results, a pay-equity analysis, a Metric); the basis is legitimate interest.
 * The intent is to keep a plan five years after it closes, but the rule `action-plans.plans` has no
 * pack minimum yet, so plans are retained until one is validated, and there is no erase handler: a
 * plan is never proposed for disposal apart from its Origin Kind's record. Each plan also keeps the
 * Data Class and retention rule its Origin Kind declared when it was drafted. Not legal advice.
 */
import { and, asc, eq } from 'drizzle-orm';
import type { ProcessingDeclaration } from '../../db/schema/columns';
import type { OperationContext } from '../http';
import type { Id } from '../ids';
import { actionPlansAction, actionPlansPlan, actionPlansUpdate } from './schema';

/** A Person's part in Action Plans, for an access request: the plans and actions they own and the updates they recorded. */
async function exportPlans(ctx: OperationContext, personId: Id): Promise<unknown> {
  const org = ctx.organization.id;
  const owned = await ctx.tx.select({ id: actionPlansPlan.id, originKind: actionPlansPlan.originKind, title: actionPlansPlan.title, state: actionPlansPlan.state, dueOn: actionPlansPlan.dueOn })
    .from(actionPlansPlan)
    .where(and(eq(actionPlansPlan.organizationId, org), eq(actionPlansPlan.ownerPersonId, personId)))
    .orderBy(asc(actionPlansPlan.createdAt));
  const actions = await ctx.tx.select({ planId: actionPlansAction.planId, title: actionPlansAction.title, state: actionPlansAction.state, dueOn: actionPlansAction.dueOn })
    .from(actionPlansAction)
    .where(and(eq(actionPlansAction.organizationId, org), eq(actionPlansAction.ownerPersonId, personId)))
    .orderBy(asc(actionPlansAction.createdAt));
  const updates = await ctx.tx.select({ planId: actionPlansUpdate.planId, status: actionPlansUpdate.status, note: actionPlansUpdate.note, recordedAt: actionPlansUpdate.recordedAt })
    .from(actionPlansUpdate)
    .where(and(eq(actionPlansUpdate.organizationId, org), eq(actionPlansUpdate.recordedByPersonId, personId)))
    .orderBy(asc(actionPlansUpdate.recordedAt));
  return { plans: owned, actions, updates };
}

export const privacy = [
  {
    activity: 'action-plans.plans',
    purposeKey: 'huvela.action_plans.privacy.plans',
    dataClasses: ['directory', 'employment'],
    tables: [actionPlansPlan, actionPlansAction, actionPlansUpdate],
    legalBasis: 'legitimate_interest',
    retention: 'action-plans.plans',
    export: exportPlans,
  },
] as const satisfies readonly ProcessingDeclaration<OperationContext>[];

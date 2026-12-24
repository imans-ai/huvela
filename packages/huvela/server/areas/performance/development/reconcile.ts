/**
 * The reconciliation of a contributed action kind's completion event: every open action of that
 * kind and reference, in a plan still draft or active, becomes `done` on the day the event is
 * handled. Idempotent by reference: an action already done or cancelled is left as it is, so a
 * second delivery writes nothing. Internal to the group; `registerDevelopmentActionKind` subscribes
 * it to the kind's event.
 */
import { and, eq, inArray, notInArray } from 'drizzle-orm';
import { recordAuditEvent } from '../../../kernel/audit';
import type { CommandContext } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import { actionKind, developmentToday } from './common';
import { performanceDevelopmentAction, performanceDevelopmentPlan } from './schema';

const a = performanceDevelopmentAction;
const p = performanceDevelopmentPlan;

/** Marks done the open actions of a contributed kind that name `ref`; returns the actions it changed. */
export async function reconcileContributedActions(ctx: CommandContext, input: { kind: string; ref: string }): Promise<readonly Id[]> {
  const rows = await ctx.tx.select({ action: a, plan: p }).from(a)
    .innerJoin(p, and(eq(p.organizationId, a.organizationId), eq(p.id, a.planId)))
    .where(and(
      eq(a.organizationId, ctx.organization.id),
      eq(a.kind, input.kind),
      eq(a.externalRef, input.ref),
      notInArray(a.state, ['done', 'cancelled']),
      inArray(p.state, ['draft', 'active']),
    ));
  const on = developmentToday(ctx);
  const changed: Id[] = [];
  for (const { action, plan } of rows) {
    await ctx.tx.update(a)
      .set({ state: 'done', completedOn: on, updatedAt: ctx.clock.now(), version: action.version + 1 })
      .where(and(eq(a.organizationId, ctx.organization.id), eq(a.id, action.id)));
    await recordAuditEvent(ctx, {
      action: 'performance.development_action.completed',
      subject: { kind: actionKind, id: action.id, personId: plan.personId, legalEntityId: plan.legalEntityId, employmentRelationshipId: plan.relationshipId },
      reason: `${input.kind} completed`,
      changes: [{ table: a, id: action.id, fields: [{ column: a.state, from: action.state, to: 'done' }, a.completedOn] }],
    });
    changed.push(action.id);
  }
  return changed;
}

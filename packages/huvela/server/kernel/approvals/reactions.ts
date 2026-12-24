/**
 * How the approvals module reacts to the world changing under an open case (ADR 0007, ADR 0016):
 *
 * - **Management changes** (`people.management.changed.v1`, published by the people area: a head,
 *   acting or reporting change that alters who manages whom, with its effective date): the active
 *   steps that came from the line-manager rules (of the subject or of a relationship a fact names)
 *   or the Unit Head rule are resolved again. A change that is
 *   future-dated when published is re-resolved by this module's own due work on its date, because
 *   no event fires on the effective date (ADR 0015); the authority check at decision time is the
 *   backstop.
 * - **Grant changes** (`access.grant.created.v1`, `access.grant.ended.v1`): the steps that came from
 *   "holders of an Access Profile" are resolved again.
 * - **Due work**: overdue stages escalate (people are added; escalation never decides), reminders
 *   go out, and a case still open on its expiry day expires.
 *
 * Every change to a case is audited. Handlers re-read the case and are idempotent.
 */
import { and, eq } from 'drizzle-orm';
import { z } from 'zod';
import { recordAuditEvent } from '../audit';
import type { CommandContext } from '../http';
import { Id } from '../ids';
import { defineEventType } from '../outbox';
import { schedule } from '../scheduler';
import { LocalDate, TimeZone } from '../time';
import { eligible } from './domain/cases';
import type { ApproverRuleKind } from './domain/routes';
import { auditSubjectOf } from './cases';
import {
  ESCALATION_SEAT, closeCase, findCase, insertSteps, lockCase, requesterOf, reresolveCase, routeOf, scopeFor, stageSteps, typeOf,
} from './engine';
import { approvalCaseKind, approvalsToday } from './kinds';
import { notifyReminder } from './notices';
import { candidatesOf, exclusionsOf } from './resolve';
import { approvalCase, approvalStep } from './schema';
import { reresolveWork } from './work';

/**
 * The event this module subscribes to, as the people spec (ADR 0015) names it. The people area
 * declares and publishes it; the shape here is what approvals reads of it (extra fields are
 * ignored), so delivery works by name whichever module declared it first.
 */
export const managementChanged = defineEventType('people.management.changed.v1', z.object({
  effectiveDate: LocalDate.schema,
  relationshipIds: z.array(Id.schema).optional(),
  unitIds: z.array(Id.schema).optional(),
}));

const KINDS_OF: Record<'management' | 'grants', readonly ApproverRuleKind[]> = {
  management: ['line_manager', 'line_manager_of_fact', 'unit_head'],
  grants: ['profile_holders'],
};

/** Resolves again the active steps of every open case whose stage has a rule of the reason's kinds; each change audited. */
export async function reresolveOpenCases(ctx: CommandContext, reason: 'management' | 'grants'): Promise<number> {
  const open = await ctx.tx.select({ id: approvalCase.id }).from(approvalCase)
    .where(and(eq(approvalCase.organizationId, ctx.organization.id), eq(approvalCase.state, 'pending')));
  let changed = 0;
  for (const { id } of open) {
    const row = await lockCase(ctx, id);
    if (!(await reresolveCase(ctx, row, KINDS_OF[reason]))) continue;
    changed += 1;
    await recordAuditEvent(ctx, {
      action: 'approvals.approval_step.reresolved',
      subject: auditSubjectOf(row),
      reason: reason === 'management' ? 'A management change altered who manages the subject' : 'A Grant change altered who holds the profile',
      changes: [{ table: approvalCase, id: row.id, fields: [approvalCase.blocked] }],
    });
  }
  return changed;
}

/** A management change: re-resolve now, or on its effective date when it is still in the future. */
export async function onManagementChanged(ctx: CommandContext, event: { subject: { kind: string; id: Id }; data: { effectiveDate: LocalDate } }): Promise<void> {
  if (event.data.effectiveDate > approvalsToday(ctx)) {
    await schedule(ctx, reresolveWork, {
      subject: { kind: approvalCaseKind, id: event.subject.id },
      key: `management:${event.data.effectiveDate}`,
      due: { date: event.data.effectiveDate, timeZone: TimeZone.utc },
      payload: { effectiveDate: event.data.effectiveDate, reason: 'management' },
    });
    return;
  }
  await reresolveOpenCases(ctx, 'management');
}

/** An overdue stage: its escalation target is added as approvers of the stage, never as a decision. */
export async function escalate(ctx: CommandContext, payload: { caseId: Id; round: number; stageIndex: number }): Promise<void> {
  const found = await findCase(ctx, payload.caseId);
  if (!found || found.state !== 'pending' || found.round !== payload.round || found.stageIndex !== payload.stageIndex) return;
  const row = await lockCase(ctx, payload.caseId);
  const route = await routeOf(ctx, row);
  const stage = route.stages[payload.stageIndex];
  if (!stage?.escalation) return;
  const type = typeOf(row);
  const scope = scopeFor(row, type, approvalsToday(ctx));
  const steps = await stageSteps(ctx, row, payload.stageIndex);
  const already = steps.filter(step => step.state === 'pending').map(step => ({ personId: step.approverPersonId, userId: step.approverUserId }));
  const exclusions = await exclusionsOf(ctx, scope, requesterOf(row));
  const asked = eligible(await candidatesOf(ctx, stage.escalation, scope), {
    userIds: [...exclusions.userIds, ...already.flatMap(item => (item.userId ? [item.userId] : []))],
    personIds: [...exclusions.personIds, ...already.flatMap(item => (item.personId ? [item.personId] : []))],
    declaredPersonIds: exclusions.declaredPersonIds,
  });
  if (asked.length === 0) return;
  const inserted = await insertSteps(ctx, row, { index: payload.stageIndex, key: stage.key }, asked.map(candidate => ({
    seat: ESCALATION_SEAT, rule: stage.escalation!, kind: 'escalation' as const, candidate,
  })), null);
  await recordAuditEvent(ctx, {
    action: 'approvals.approval_step.escalated',
    subject: auditSubjectOf(row),
    changes: inserted.map(step => ({ table: approvalStep, id: step.id, fields: [approvalStep.kind, approvalStep.approverPersonId] })),
  });
}

/** Reminds the pending approvers of a stage still waiting. */
export async function remind(ctx: CommandContext, payload: { caseId: Id; round: number; stageIndex: number; day: number }): Promise<void> {
  const row = await findCase(ctx, payload.caseId);
  if (!row || row.state !== 'pending' || row.round !== payload.round || row.stageIndex !== payload.stageIndex) return;
  const pending = (await stageSteps(ctx, row, payload.stageIndex)).filter(step => step.state === 'pending');
  await notifyReminder(ctx, row.id, pending.map(step => ({ personId: step.approverPersonId, userId: step.approverUserId })), `reminder:${row.id}:${row.round}:${payload.stageIndex}:${payload.day}`);
}

/** A case still open on its expiry day expires: it is not approved, and the area is told. */
export async function expire(ctx: CommandContext, payload: { caseId: Id; round: number }): Promise<void> {
  const found = await findCase(ctx, payload.caseId);
  if (!found || found.round !== payload.round || (found.state !== 'pending' && found.state !== 'returned')) return;
  const row = await lockCase(ctx, payload.caseId);
  const closed = await closeCase(ctx, row, 'expired');
  await recordAuditEvent(ctx, {
    action: 'approvals.approval_case.expired',
    subject: auditSubjectOf(closed),
    changes: [{ table: approvalCase, id: row.id, fields: [{ column: approvalCase.state, from: row.state, to: 'expired' }] }],
  });
}

/**
 * The treatment Request Types on the approvals kernel. The area never computes an approver; the
 * routes below are the defaults shipped in code, and an Organization may publish variants.
 *
 * - `worktime.treatment`: the worker's request goes to the line manager (a manager's own request is
 *   about their own relationship, so it goes to their manager); a manager's request about a report
 *   goes to a time specialist (holders of the time administrator profile, or of the HR generalist,
 *   whose Grant carries `time`); HR's `disregard` of an original punch goes to the same stage, where
 *   the requester is never eligible: a second holder decides, or the recorded sole-authority outcome
 *   applies (ADR 0007). HR's other operations never reach here: they apply at once.
 * - `worktime.declared_time`: the line manager.
 *
 * `onResolved` runs in the deciding transaction: an approval applies the request, unless the day's
 * inputs changed since it was made (`needs_revision`); a rejection, a return or a withdrawal moves
 * the request's own state; the requester is told.
 */
import { and, eq } from 'drizzle-orm';
import { type Resolution, type RouteDefinition, caseTrail, defineRequestType } from '../../../kernel/approvals';
import { recordAuditEvent } from '../../../kernel/audit';
import { HuvelaError } from '../../../kernel/errors';
import type { CommandContext } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import { emit } from '../../../kernel/notifications';
import { TIME_ADMINISTRATOR } from './defaults';
import { applyDeclaredTime, applyRequest, auditSubjectOf, basisFingerprint } from './apply';
import { TIME_REQUESTS_PAGE, declaredTimeKind, treatmentRequestKind } from './kinds';
import { treatmentDecidedType } from './notices';
import { type DeclaredState, type TreatmentState, worktimeDeclaredTime, worktimeTreatmentRequest } from './schema';
import { refusal, touchDay } from './shared';

export const TREATMENT_TYPE = 'worktime.treatment';
export const DECLARED_TIME_TYPE = 'worktime.declared_time';

const fallback = { kind: 'profile_holders', profile: 'administrator' } as const;

const treatmentRoute: RouteDefinition = {
  stages: [
    {
      key: 'line_manager',
      label: 'huvela.worktime.treatment.stages.line_manager',
      approvers: [{ kind: 'line_manager', level: 1 }],
      quorum: { kind: 'any' },
      conditions: [{ fact: 'origin', operator: 'eq', value: 'worker' }],
    },
    {
      key: 'time_specialist',
      label: 'huvela.worktime.treatment.stages.time_specialist',
      approvers: [
        { kind: 'profile_holders', profile: TIME_ADMINISTRATOR, dataClass: 'time' },
        { kind: 'profile_holders', profile: 'hr_generalist', dataClass: 'time' },
      ],
      quorum: { kind: 'any' },
      conditions: [{ fact: 'origin', operator: 'in', value: ['manager', 'hr'] }],
    },
  ],
  fallback,
};

const declaredRoute: RouteDefinition = {
  stages: [
    {
      key: 'line_manager',
      label: 'huvela.worktime.treatment.stages.line_manager',
      approvers: [{ kind: 'line_manager', level: 1 }],
      quorum: { kind: 'any' },
    },
  ],
  fallback,
};

/** The facts a route may use. */
export const treatmentFacts = (input: { origin: string; hasDisregard: boolean; legalEntityId: Id }) => ({
  origin: input.origin,
  has_disregard: input.hasDisregard,
  legal_entity: input.legalEntityId,
});

/** The comment of the decision that closed the case, for the requester. */
async function lastComment(ctx: CommandContext, caseId: Id): Promise<string | null> {
  try {
    const trail = await caseTrail(ctx, { caseId });
    return [...trail.decisions].reverse().find(decision => !decision.superseded)?.comment ?? null;
  }
  catch (error) {
    // Someone off the case closed it (a cancellation): there is no comment to keep.
    if (HuvelaError.is(error, 'not_found')) return null;
    throw error;
  }
}

const CLOSED: Readonly<Record<Exclude<Resolution['state'], 'approved'>, TreatmentState>> = {
  rejected: 'rejected',
  returned: 'draft',
  withdrawn: 'withdrawn',
  expired: 'withdrawn',
  cancelled: 'withdrawn',
};

async function onTreatmentResolved(ctx: CommandContext, resolution: Resolution): Promise<void> {
  const [row] = await ctx.tx.select().from(worktimeTreatmentRequest)
    .where(and(eq(worktimeTreatmentRequest.organizationId, ctx.organization.id), eq(worktimeTreatmentRequest.id, resolution.subject.id)))
    .for('update');
  if (!row) throw refusal('not_found', 'request_not_found');
  // A request superseded, withdrawn or applied meanwhile: the case's end changes nothing.
  if (row.state !== 'requested') return;
  const now = ctx.clock.now();
  let outcome: TreatmentState;
  if (resolution.state === 'approved' && await basisFingerprint(ctx, row.relationshipId, row.operationalDay) === row.basisFingerprint) {
    outcome = 'applied';
    await applyRequest(ctx, { ...row, decidedAt: now }, { action: 'worktime.treatment.approved' });
  }
  else {
    // An approval of a day whose inputs changed since the request is not applied mechanically.
    outcome = resolution.state === 'approved' ? 'needs_revision' : CLOSED[resolution.state];
    const comment = outcome === 'withdrawn' ? null : await lastComment(ctx, resolution.caseId);
    await ctx.tx.update(worktimeTreatmentRequest)
      .set({ state: outcome, decidedAt: now, decisionComment: comment, version: row.version + 1 })
      .where(and(eq(worktimeTreatmentRequest.organizationId, ctx.organization.id), eq(worktimeTreatmentRequest.id, row.id)));
    await recordAuditEvent(ctx, {
      action: `worktime.treatment.${outcome === 'draft' ? 'returned' : outcome}`,
      subject: auditSubjectOf(treatmentRequestKind, row),
      changes: [{ table: worktimeTreatmentRequest, id: row.id, fields: [{ column: worktimeTreatmentRequest.state, from: row.state, to: outcome }] }],
    });
    // The request no longer waits: its `pending_treatment` finding goes.
    await touchDay(ctx, { relationshipId: row.relationshipId, legalEntityId: row.legalEntityId, day: row.operationalDay, cause: 'treatment' });
  }
  if (outcome !== 'withdrawn') {
    await emit(ctx, {
      type: treatmentDecidedType,
      recipients: row.requesterPersonId ? [{ personId: row.requesterPersonId }] : [{ userId: row.requestedBy }],
      subject: { kind: treatmentRequestKind, id: row.id, personId: row.personId, relationshipId: row.relationshipId, legalEntityId: row.legalEntityId },
      params: { dayOn: row.operationalDay },
      key: `worktime.treatment_decided:${row.id}:${row.version}`,
    });
  }
}

async function onDeclaredResolved(ctx: CommandContext, resolution: Resolution): Promise<void> {
  const [row] = await ctx.tx.select().from(worktimeDeclaredTime)
    .where(and(eq(worktimeDeclaredTime.organizationId, ctx.organization.id), eq(worktimeDeclaredTime.id, resolution.subject.id)))
    .for('update');
  if (!row) throw refusal('not_found', 'declared_not_found');
  if (row.state !== 'requested') return;
  const now = ctx.clock.now();
  if (resolution.state === 'approved') {
    await applyDeclaredTime(ctx, { ...row, decidedAt: now }, { action: 'worktime.declared_time.approved' });
  }
  else {
    // A Declared Time has no draft: a return ends it like a rejection, and the worker declares again.
    const state: DeclaredState = resolution.state === 'rejected' || resolution.state === 'returned' ? 'rejected' : 'withdrawn';
    const comment = state === 'rejected' ? await lastComment(ctx, resolution.caseId) : null;
    await ctx.tx.update(worktimeDeclaredTime)
      .set({ state, decidedAt: now, decisionComment: comment, version: row.version + 1 })
      .where(and(eq(worktimeDeclaredTime.organizationId, ctx.organization.id), eq(worktimeDeclaredTime.id, row.id)));
    await recordAuditEvent(ctx, {
      action: `worktime.declared_time.${state}`,
      subject: auditSubjectOf(declaredTimeKind, row),
      changes: [{ table: worktimeDeclaredTime, id: row.id, fields: [{ column: worktimeDeclaredTime.state, from: row.state, to: state }] }],
    });
    await touchDay(ctx, { relationshipId: row.relationshipId, legalEntityId: row.legalEntityId, day: row.operationalDay, cause: 'declared_time' });
  }
  if (resolution.state === 'approved' || resolution.state === 'rejected' || resolution.state === 'returned') {
    await emit(ctx, {
      type: treatmentDecidedType,
      recipients: row.requesterPersonId ? [{ personId: row.requesterPersonId }] : [{ userId: row.requestedBy }],
      subject: { kind: declaredTimeKind, id: row.id, personId: row.personId, relationshipId: row.relationshipId, legalEntityId: row.legalEntityId },
      params: { dayOn: row.operationalDay },
      key: `worktime.declared_decided:${row.id}:${row.version}`,
    });
  }
}

export const treatmentRequestType = defineRequestType({
  key: TREATMENT_TYPE,
  labelKey: 'huvela.worktime.treatment.request_types.treatment',
  subjectKind: treatmentRequestKind,
  facts: { origin: 'code', has_disregard: 'boolean', legal_entity: 'legal_entity' },
  defaultRoute: treatmentRoute,
  link: subject => `${TIME_REQUESTS_PAGE}?request=${subject.id}`,
  onResolved: onTreatmentResolved,
});

export const declaredTimeRequestType = defineRequestType({
  key: DECLARED_TIME_TYPE,
  labelKey: 'huvela.worktime.treatment.request_types.declared_time',
  subjectKind: declaredTimeKind,
  facts: { origin: 'code', legal_entity: 'legal_entity' },
  defaultRoute: declaredRoute,
  link: subject => `${TIME_REQUESTS_PAGE}?declared=${subject.id}`,
  onResolved: onDeclaredResolved,
});

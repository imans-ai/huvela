/**
 * The personal data the `approvals` kernel module holds, as Processing Registry declarations. Read
 * by the composition root.
 *
 * Approval Cases name who asked, who was asked to decide and who decided (for whom, as a
 * Substitute), with their reasons, and who may not decide; Substitutes name an approver and their stand-in; a published
 * route names who published it. The purpose is deciding the requests of the employment relationship
 * with a trail of who had authority and what they decided (ADR 0007); the basis is the contract.
 * A decision is evidence for the record it decided, so the trail is kept as long as the records of
 * the relationship (`labour.records`) and has no erase handler of its own: it is never proposed for
 * disposal apart from the area's record. Not legal advice.
 */
import { and, asc, eq, or, sql } from 'drizzle-orm';
import type { ProcessingDeclaration } from '../../db/schema/columns';
import type { OperationContext } from '../http';
import type { Id } from '../ids';
import { approvalCase, approvalDecision, approvalRouteVersion, approvalStep, approverSubstitute } from './schema';

/** A Person's part in approvals, for an access request: the cases they asked, were asked or are excluded from, their decisions and Substitutes. */
async function exportApprovals(ctx: OperationContext, personId: Id): Promise<unknown> {
  const org = ctx.organization.id;
  const requested = await ctx.tx.select({
    id: approvalCase.id, requestType: approvalCase.requestType, state: approvalCase.state, openedAt: approvalCase.openedAt, resolvedAt: approvalCase.resolvedAt,
  }).from(approvalCase)
    .where(and(eq(approvalCase.organizationId, org), or(eq(approvalCase.requesterPersonId, personId), eq(approvalCase.personId, personId))))
    .orderBy(asc(approvalCase.openedAt));
  const excludedFrom = await ctx.tx.select({ id: approvalCase.id, requestType: approvalCase.requestType, state: approvalCase.state, openedAt: approvalCase.openedAt })
    .from(approvalCase)
    .where(and(eq(approvalCase.organizationId, org), sql`${approvalCase.excludedPersons} @> ${JSON.stringify([personId])}::jsonb`))
    .orderBy(asc(approvalCase.openedAt));
  const steps = await ctx.tx.select({ caseId: approvalStep.caseId, stageKey: approvalStep.stageKey, kind: approvalStep.kind, state: approvalStep.state, activatedAt: approvalStep.activatedAt })
    .from(approvalStep)
    .where(and(eq(approvalStep.organizationId, org), eq(approvalStep.approverPersonId, personId)))
    .orderBy(asc(approvalStep.activatedAt));
  const decisions = await ctx.tx.select({ caseId: approvalDecision.caseId, outcome: approvalDecision.outcome, comment: approvalDecision.comment, actedAs: approvalDecision.actedAs, decidedAt: approvalDecision.decidedAt })
    .from(approvalDecision)
    .where(and(eq(approvalDecision.organizationId, org), or(eq(approvalDecision.actorPersonId, personId), eq(approvalDecision.onBehalfOfPersonId, personId))))
    .orderBy(asc(approvalDecision.decidedAt));
  const substitutes = await ctx.tx.select({
    approverPersonId: approverSubstitute.approverPersonId, substitutePersonId: approverSubstitute.substitutePersonId, from: approverSubstitute.from, to: approverSubstitute.to, endedAt: approverSubstitute.endedAt,
  }).from(approverSubstitute)
    .where(and(eq(approverSubstitute.organizationId, org), or(eq(approverSubstitute.approverPersonId, personId), eq(approverSubstitute.substitutePersonId, personId))));
  return { requested, excludedFrom, steps, decisions, substitutes };
}

export const privacy = [
  {
    activity: 'approvals.decisions',
    purposeKey: 'huvela.approvals.privacy.decisions',
    dataClasses: ['directory'],
    tables: [approvalCase, approvalStep, approvalDecision, approverSubstitute, approvalRouteVersion],
    legalBasis: 'contract',
    retention: 'labour.records',
    export: exportApprovals,
  },
] as const satisfies readonly ProcessingDeclaration<OperationContext>[];

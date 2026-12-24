/**
 * The Processing Registry handlers of Feedback: the data-subject export (Feedback received and
 * given, withdrawn items marked until disposed of, the requests made, the invitations received and
 * the reports made) and the erasure the disposal path runs. Feedback belongs to the Organization
 * rather than to one Legal Entity, so an erasure removes what the Person wrote, received, asked and
 * reported whatever the entity. Internal to the group.
 */
import { and, eq, inArray, or } from 'drizzle-orm';
import type { ErasureScope } from '../../../db/schema/columns';
import type { OperationContext } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import { performanceFeedback, performanceFeedbackInvitation, performanceFeedbackReport, performanceFeedbackRequest } from './schema';

export async function exportFeedback(ctx: OperationContext, personId: Id): Promise<unknown> {
  const organizationId = ctx.organization.id;
  const items = await ctx.tx.select().from(performanceFeedback)
    .where(and(eq(performanceFeedback.organizationId, organizationId), or(eq(performanceFeedback.recipientPersonId, personId), eq(performanceFeedback.authorPersonId, personId))));
  const shape = (row: (typeof items)[number]) => ({
    id: row.id,
    framework: row.framework,
    body: row.body,
    visibility: row.visibility,
    state: row.state,
    competency: row.competencyName,
    goalId: row.goalId,
    sentAt: row.sentAt,
    firstOpenedAt: row.firstOpenedAt,
    archivedAt: row.archivedAt,
    withdrawnAt: row.withdrawnAt,
  });
  const requests = await ctx.tx.select().from(performanceFeedbackRequest)
    .where(and(eq(performanceFeedbackRequest.organizationId, organizationId), eq(performanceFeedbackRequest.askerPersonId, personId)));
  const invitations = await ctx.tx.select().from(performanceFeedbackInvitation)
    .where(and(eq(performanceFeedbackInvitation.organizationId, organizationId), eq(performanceFeedbackInvitation.inviteePersonId, personId)));
  const reports = await ctx.tx.select().from(performanceFeedbackReport)
    .where(and(eq(performanceFeedbackReport.organizationId, organizationId), eq(performanceFeedbackReport.reporterPersonId, personId)));
  return {
    received: items.filter(row => row.recipientPersonId === personId).map(shape),
    given: items.filter(row => row.authorPersonId === personId).map(shape),
    requests: requests.map(row => ({ id: row.id, askedAs: row.askedAs, prompt: row.prompt, dueOn: row.dueOn, state: row.state })),
    invitations: invitations.map(row => ({ requestId: row.requestId, state: row.state, declineReason: row.declineReason })),
    reports: reports.map(row => ({ feedbackId: row.feedbackId, reason: row.reason, note: row.note, reportedAt: row.reportedAt, outcome: row.outcome })),
  };
}

export async function eraseFeedback(ctx: OperationContext, personId: Id, _scope: ErasureScope): Promise<void> {
  const organizationId = ctx.organization.id;
  const items = (await ctx.tx.select({ id: performanceFeedback.id }).from(performanceFeedback)
    .where(and(eq(performanceFeedback.organizationId, organizationId), or(eq(performanceFeedback.recipientPersonId, personId), eq(performanceFeedback.authorPersonId, personId)))))
    .map(row => row.id);
  const requests = (await ctx.tx.select({ id: performanceFeedbackRequest.id }).from(performanceFeedbackRequest)
    .where(and(eq(performanceFeedbackRequest.organizationId, organizationId), or(eq(performanceFeedbackRequest.askerPersonId, personId), eq(performanceFeedbackRequest.subjectPersonId, personId)))))
    .map(row => row.id);
  if (items.length > 0) {
    await ctx.tx.update(performanceFeedbackInvitation).set({ feedbackId: null })
      .where(and(eq(performanceFeedbackInvitation.organizationId, organizationId), inArray(performanceFeedbackInvitation.feedbackId, items)));
    await ctx.tx.delete(performanceFeedbackReport).where(and(eq(performanceFeedbackReport.organizationId, organizationId), inArray(performanceFeedbackReport.feedbackId, items)));
  }
  await ctx.tx.update(performanceFeedback).set({ invitationId: null })
    .where(and(
      eq(performanceFeedback.organizationId, organizationId),
      inArray(performanceFeedback.invitationId, ctx.tx.select({ id: performanceFeedbackInvitation.id }).from(performanceFeedbackInvitation)
        .where(and(eq(performanceFeedbackInvitation.organizationId, organizationId), or(
          eq(performanceFeedbackInvitation.inviteePersonId, personId),
          ...(requests.length > 0 ? [inArray(performanceFeedbackInvitation.requestId, requests)] : []),
        )))),
    ));
  if (items.length > 0) await ctx.tx.delete(performanceFeedback).where(and(eq(performanceFeedback.organizationId, organizationId), inArray(performanceFeedback.id, items)));
  await ctx.tx.delete(performanceFeedbackInvitation)
    .where(and(eq(performanceFeedbackInvitation.organizationId, organizationId), or(
      eq(performanceFeedbackInvitation.inviteePersonId, personId),
      ...(requests.length > 0 ? [inArray(performanceFeedbackInvitation.requestId, requests)] : []),
    )));
  if (requests.length > 0) await ctx.tx.delete(performanceFeedbackRequest).where(and(eq(performanceFeedbackRequest.organizationId, organizationId), inArray(performanceFeedbackRequest.id, requests)));
  await ctx.tx.delete(performanceFeedbackReport)
    .where(and(eq(performanceFeedbackReport.organizationId, organizationId), eq(performanceFeedbackReport.reporterPersonId, personId)));
}

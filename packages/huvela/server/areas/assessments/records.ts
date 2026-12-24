/**
 * What the `assessments` area holds about a Person, for the Processing Registry: the export of an
 * access request, and the erase handler the privacy module's disposal path calls 90 days after the
 * relationship ends. A result is about the Person, not one Legal Entity, so disposal under any of
 * their Legal Entities removes it all.
 */
import { and, eq, inArray } from 'drizzle-orm';
import type { OperationContext } from '../../kernel/http';
import type { Id } from '../../kernel/ids';
import {
  assessmentsApplication, assessmentsFeedbackSession, assessmentsProfessional, assessmentsReflection, assessmentsResult, assessmentsShare, assessmentsShareView,
} from './schema';

/** The Person's Applications, results (scores included), shares with their views, and reflections. */
export async function exportResults(ctx: OperationContext, personId: Id): Promise<unknown> {
  const organizationId = ctx.organization.id;
  const applications = await ctx.tx.select().from(assessmentsApplication)
    .where(and(eq(assessmentsApplication.organizationId, organizationId), eq(assessmentsApplication.personId, personId)));
  const results = await ctx.tx.select().from(assessmentsResult)
    .where(and(eq(assessmentsResult.organizationId, organizationId), eq(assessmentsResult.personId, personId)));
  const shares = await ctx.tx.select().from(assessmentsShare)
    .where(and(eq(assessmentsShare.organizationId, organizationId), eq(assessmentsShare.personId, personId)));
  const views = shares.length === 0
    ? []
    : await ctx.tx.select().from(assessmentsShareView)
        .where(and(eq(assessmentsShareView.organizationId, organizationId), inArray(assessmentsShareView.shareId, shares.map(row => row.id))));
  const reflections = await ctx.tx.select().from(assessmentsReflection)
    .where(and(eq(assessmentsReflection.organizationId, organizationId), eq(assessmentsReflection.personId, personId)));
  return {
    applications: applications.map(row => ({ id: row.id, instrumentId: row.instrumentId, state: row.state, locale: row.locale, noticeAcceptedAt: row.noticeAcceptedAt, completedAt: row.completedAt })),
    results: results.map(row => ({ id: row.id, applicationId: row.applicationId, origin: row.origin, state: row.state, scores: row.scores, summary: row.summary, completedOn: row.completedOn, validUntil: row.validUntil })),
    shares: shares.map(row => ({
      id: row.id,
      resultId: row.resultId,
      recipientPersonId: row.recipientPersonId,
      startsOn: row.startsOn,
      expiresOn: row.expiresOn,
      endReason: row.endReason,
      views: views.filter(view => view.shareId === row.id).map(view => view.viewedAt),
    })),
    reflections: reflections.map(row => ({ resultId: row.resultId, text: row.text, savedAt: row.savedAt })),
  };
}

/** Deletes everything the area holds about the Person's assessments, on the disposal path. */
export async function eraseResults(ctx: OperationContext, personId: Id): Promise<void> {
  const organizationId = ctx.organization.id;
  const applicationIds = (await ctx.tx.select({ id: assessmentsApplication.id }).from(assessmentsApplication)
    .where(and(eq(assessmentsApplication.organizationId, organizationId), eq(assessmentsApplication.personId, personId)))).map(row => row.id);
  const shareIds = (await ctx.tx.select({ id: assessmentsShare.id }).from(assessmentsShare)
    .where(and(eq(assessmentsShare.organizationId, organizationId), eq(assessmentsShare.personId, personId)))).map(row => row.id);
  if (shareIds.length > 0) {
    await ctx.tx.delete(assessmentsShareView).where(and(eq(assessmentsShareView.organizationId, organizationId), inArray(assessmentsShareView.shareId, shareIds)));
    await ctx.tx.delete(assessmentsShare).where(and(eq(assessmentsShare.organizationId, organizationId), inArray(assessmentsShare.id, shareIds)));
  }
  await ctx.tx.delete(assessmentsReflection).where(and(eq(assessmentsReflection.organizationId, organizationId), eq(assessmentsReflection.personId, personId)));
  if (applicationIds.length > 0) {
    await ctx.tx.delete(assessmentsFeedbackSession).where(and(eq(assessmentsFeedbackSession.organizationId, organizationId), inArray(assessmentsFeedbackSession.applicationId, applicationIds)));
    await ctx.tx.delete(assessmentsResult).where(and(eq(assessmentsResult.organizationId, organizationId), inArray(assessmentsResult.applicationId, applicationIds)));
    await ctx.tx.delete(assessmentsApplication).where(and(eq(assessmentsApplication.organizationId, organizationId), inArray(assessmentsApplication.id, applicationIds)));
  }
}

/** A professional's own registration. */
export async function exportProfessional(ctx: OperationContext, personId: Id): Promise<unknown> {
  const [row] = await ctx.tx.select().from(assessmentsProfessional)
    .where(and(eq(assessmentsProfessional.organizationId, ctx.organization.id), eq(assessmentsProfessional.personId, personId)));
  return row ? { council: row.council, region: row.region, number: row.number, verifiedOn: row.verifiedOn, active: row.active } : null;
}

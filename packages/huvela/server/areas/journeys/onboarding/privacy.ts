/**
 * Processing Registry declarations of operation group `onboarding` of the `journeys` area. Spread
 * into the area's `privacy.ts`. The periods the log gives are defaults pending validation; until a
 * pack lists a rule of this group's own, the records are kept with the personnel record under the
 * pack's `labour.records` rule (the longer period). There is no Onboarding Survey.
 *
 * - `journeys.briefs`: First-day Briefs (class `directory`; basis the contract). The erase handler
 *   removes the briefs of the Person's onboardings with one Legal Entity.
 * - `journeys.check_ins`: Check-ins and their attention points (`employment` for the states,
 *   `performance` for the notes; basis legitimate interest). The export returns the Person's own
 *   Check-ins with both sides' notes; the erase handler removes them.
 * - `journeys.trial_reviews`: Trial Reviews (class `employment`; basis the contract), kept with the
 *   personnel record. The export returns each review's term, recommendation and outcome, without
 *   who recommended it.
 */
import { and, eq, inArray } from 'drizzle-orm';
import type { ErasureScope, ProcessingDeclaration } from '../../../db/schema/columns';
import type { OperationContext } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import { journeysAttentionPoint, journeysBrief, journeysCheckIn, journeysTrialReview } from './schema';

const of = (ctx: OperationContext) => ctx.organization.id;

async function exportBriefs(ctx: OperationContext, personId: Id) {
  const rows = await ctx.tx.select().from(journeysBrief).where(and(eq(journeysBrief.organizationId, of(ctx)), eq(journeysBrief.personId, personId)));
  return rows.map(row => ({
    journeyId: row.journeyId, arrivalTime: row.arrivalTime, timeZone: row.timeZone, place: row.place, link: row.link, whatToBring: row.whatToBring, agenda: row.agenda, support: row.support, releasedAt: row.releasedAt,
  }));
}

async function eraseBriefs(ctx: OperationContext, personId: Id, scope: ErasureScope): Promise<void> {
  await ctx.tx.delete(journeysBrief).where(and(eq(journeysBrief.organizationId, of(ctx)), eq(journeysBrief.personId, personId), eq(journeysBrief.legalEntityId, scope.legalEntityId)));
}

async function exportCheckIns(ctx: OperationContext, personId: Id) {
  const rows = await ctx.tx.select().from(journeysCheckIn).where(and(eq(journeysCheckIn.organizationId, of(ctx)), eq(journeysCheckIn.personId, personId)));
  const points = rows.length === 0
    ? []
    : await ctx.tx.select().from(journeysAttentionPoint).where(and(eq(journeysAttentionPoint.organizationId, of(ctx)), inArray(journeysAttentionPoint.checkInId, rows.map(row => row.id))));
  return rows.map(row => ({
    journeyId: row.journeyId,
    milestone: row.milestone,
    state: row.state,
    heldOn: row.heldOn,
    managerNotes: row.managerNotes,
    newcomerNotes: row.newcomerNotes,
    skipReason: row.skipReason,
    attentionPoints: points.filter(point => point.checkInId === row.id).map(point => ({ topic: point.topic, note: point.note, followUpOn: point.followUpOn, state: point.state })),
  }));
}

async function eraseCheckIns(ctx: OperationContext, personId: Id, scope: ErasureScope): Promise<void> {
  const ids = (await ctx.tx.select({ id: journeysCheckIn.id }).from(journeysCheckIn)
    .where(and(eq(journeysCheckIn.organizationId, of(ctx)), eq(journeysCheckIn.personId, personId), eq(journeysCheckIn.legalEntityId, scope.legalEntityId)))).map(row => row.id);
  if (ids.length === 0) return;
  await ctx.tx.delete(journeysAttentionPoint).where(and(eq(journeysAttentionPoint.organizationId, of(ctx)), inArray(journeysAttentionPoint.checkInId, ids)));
  await ctx.tx.delete(journeysCheckIn).where(and(eq(journeysCheckIn.organizationId, of(ctx)), inArray(journeysCheckIn.id, ids)));
}

async function exportTrialReviews(ctx: OperationContext, personId: Id) {
  const rows = await ctx.tx.select().from(journeysTrialReview).where(and(eq(journeysTrialReview.organizationId, of(ctx)), eq(journeysTrialReview.personId, personId)));
  return rows.map(row => ({ termEnd: row.termEnd, sequence: row.sequence, state: row.state, recommendation: row.recommendation, extendTo: row.extendTo, outcome: row.outcome, decidedAt: row.decidedAt }));
}

async function eraseTrialReviews(ctx: OperationContext, personId: Id, scope: ErasureScope): Promise<void> {
  await ctx.tx.delete(journeysTrialReview).where(and(eq(journeysTrialReview.organizationId, of(ctx)), eq(journeysTrialReview.personId, personId), eq(journeysTrialReview.legalEntityId, scope.legalEntityId)));
}

export const privacy = [
  {
    activity: 'journeys.briefs',
    purposeKey: 'huvela.journeys.onboarding.privacy.briefs',
    dataClasses: ['directory'],
    tables: [journeysBrief],
    legalBasis: 'contract',
    retention: 'labour.records',
    export: exportBriefs,
    erase: eraseBriefs,
  },
  {
    activity: 'journeys.check_ins',
    purposeKey: 'huvela.journeys.onboarding.privacy.check_ins',
    dataClasses: ['employment', 'performance'],
    tables: [journeysCheckIn, journeysAttentionPoint],
    legalBasis: 'legitimate_interest',
    retention: 'labour.records',
    export: exportCheckIns,
    erase: eraseCheckIns,
  },
  {
    activity: 'journeys.trial_reviews',
    purposeKey: 'huvela.journeys.onboarding.privacy.trial_reviews',
    dataClasses: ['employment'],
    tables: [journeysTrialReview],
    legalBasis: 'contract',
    retention: 'labour.records',
    export: exportTrialReviews,
    erase: eraseTrialReviews,
  },
] as const satisfies readonly ProcessingDeclaration<OperationContext>[];

/**
 * Release and acknowledgement (ADR 0102).
 *
 * - `releaseReview`: the Reviewing Manager releases a `ready` review inside the cycle's release
 *   window (template `manager_within_window`), normally at the feedback conversation; HR
 *   (`huvela.performance.manage`) may release any ready review once the window opened. `releaseCycle`
 *   is HR's bulk release (the only one for `all_at_once`). Never automatic.
 * - Release, in one transaction: seals the result version (Computed Value, labels, Explanation,
 *   what the document shows), renders the Result Document once and stores it as a Document version,
 *   records the Competency Assessments from the Reviewing Manager's ratings (idempotent per result
 *   version), asks the reviewee's Acceptance of the document (or records the acknowledgement
 *   `unavailable` for a Person without a user account), and publishes `performance.review.released.v1`.
 * - `acknowledgeResult`: the reviewee's Acceptance ("I have read this; it does not mean I agree") of
 *   that Document version, with an optional reply; `declineAcknowledgement` records that they
 *   declined, with an optional reply. An acknowledgement left pending 15 days after release reads as
 *   `elapsed`; it never blocks anything.
 */
import { and, desc, eq } from 'drizzle-orm';
import { linkedUserOf } from '../../../kernel/access';
import { recordAuditEvent } from '../../../kernel/audit';
import { acceptDocument, requestAcceptanceFor, storeDocumentFor, withdrawAcceptanceFor } from '../../../kernel/documents';
import { HuvelaError } from '../../../kernel/errors';
import { type CommandContext, type OperationContext, defineCommand } from '../../../kernel/http';
import { type Id, newId } from '../../../kernel/ids';
import { publish } from '../../../kernel/outbox';
import { people } from '../../../kernel/people-port';
import { LocalDate, today } from '../../../kernel/time';
import { recordAssessments } from '../../competencies';
import { changed, decisionsOf, derivePlacement, effectiveRatings, hasSeenCalibration, markCalibrationSeen } from '../calibration/decisions';
import { type Acknowledgement, performanceReview } from '../cycles/schema';
import { PERFORMANCE_MANAGE, PERFORMANCE_PARTICIPATE, cycleKind, notFound, refuse, requirePermission, reviewKind } from '../templates/common';
import { authorizeHr, authorizeReviewingManager, authorizeSelf, lockReview, readReview } from './access';
import { type ReviewContext, relationAnswers, reviewContext } from './context';
import { supersedeByReassessment } from './contest';
import { type ReleasedContent, assessedLevels, releasedContent, renderResultDocument, scoringInputOf } from './domain/result';
import { anonymousInput } from './anonymous';
import { classify, computeResult } from './domain/score';
import { reviewReleased } from './events';
import { performanceConclusion, performanceResultVersion } from './schema';

/** The document type a Result Document is stored under (a starter item of the documents Catalog). */
export const RESULT_DOCUMENT_TYPE = 'performance_result';

/** Days after release an acknowledgement left pending reads as `elapsed` (an Organization default). */
export const ACKNOWLEDGEMENT_DAYS = 15;

/** The locale a Result Document is rendered in until the server knows the Person's own. */
const DOCUMENT_LOCALE = 'pt-br';

type ReviewRow = typeof performanceReview.$inferSelect;

/** The acknowledgement as of today: a pending one is `elapsed` once its days have passed. */
export function acknowledgementOn(row: Pick<ReviewRow, 'acknowledgement' | 'releasedAt'>, on: LocalDate, days = ACKNOWLEDGEMENT_DAYS): Acknowledgement | null {
  if (row.acknowledgement !== 'pending' || !row.releasedAt) return row.acknowledgement ?? null;
  const releasedOn = LocalDate.parse(row.releasedAt.slice(0, 10));
  return LocalDate.addDays(releasedOn, days) < on ? 'elapsed' : 'pending';
}

export interface Released {
  readonly reviewId: Id;
  readonly resultVersionId: Id;
  readonly number: number;
  readonly documentId: Id;
  readonly acknowledgement: Acknowledgement;
}

/** Store the exact document and start a fresh acknowledgement for each result version. */
export async function issueResultDocument(ctx: CommandContext, review: ReviewRow, content: ReleasedContent, number: number) {
  const html = renderResultDocument(content, DOCUMENT_LOCALE);
  const document = await storeDocumentFor(ctx, {
    type: RESULT_DOCUMENT_TYPE, personId: review.personId, relationshipId: review.relationshipId, legalEntityId: review.legalEntityId,
    subject: { kind: reviewKind, id: review.id }, dataClass: 'performance', title: content.cycleName,
    file: { name: `review-result-${number}.html`, bytes: new TextEncoder().encode(html), generated: 'text/html' },
  });
  const userId = await linkedUserOf(ctx, review.personId);
  const acceptance = userId === null
    ? null
    : await requestAcceptanceFor(ctx, {
        documentId: document.id, personId: review.personId, relationshipId: review.relationshipId,
        level: 'acknowledgement', subject: { kind: reviewKind, id: review.id },
      });
  return { documentId: document.id, documentVersionId: document.current?.id ?? null, acceptanceRequestId: acceptance?.id ?? null,
    acknowledgement: acceptance ? 'pending' as const : 'unavailable' as const };
}

/** Seals and releases one ready review; the caller authorized it. */
async function seal(ctx: CommandContext, review: ReviewRow, context: ReviewContext, input: { conversationHeldOn: LocalDate | null; capability: typeof PERFORMANCE_PARTICIPATE }): Promise<Released> {
  if (!review.conclusionId) throw refuse('domain_rule_violated', 'review_not_ready');
  const [conclusion] = await ctx.tx.select().from(performanceConclusion)
    .where(and(eq(performanceConclusion.organizationId, ctx.organization.id), eq(performanceConclusion.id, review.conclusionId)));
  if (!conclusion) throw refuse('domain_rule_violated', 'review_not_ready');
  const trail = await decisionsOf(ctx, conclusion.id);
  if (context.definition.calibration === 'required' && trail.length === 0) throw refuse('domain_rule_violated', 'calibration_incomplete');
  if (changed(trail) && !(await hasSeenCalibration(ctx, review, conclusion.id))) throw refuse('domain_rule_violated', 'calibration_not_opened');
  const ratings = effectiveRatings(conclusion, trail);
  const answers = await relationAnswers(ctx, context, input.capability);
  if (answers.manager === undefined) throw refuse('domain_rule_violated', 'manager_answer_missing');
  const result = computeResult(scoringInputOf({ definition: context.definition, forms: context.forms, goals: context.goals?.snapshot, answers, anonymous: await anonymousInput(ctx, context) }));
  const labels = context.scale?.labels ?? null;
  const suggested = labels ? classify(result.value, labels) : null;
  const final = labels?.find(label => label.code === ratings.overall) ?? null;
  const names = await people(ctx).displayNames(ctx, {
    personIds: [review.personId, ...(review.reviewingManagerPersonId ? [review.reviewingManagerPersonId] : [])],
    purpose: 'everyday',
  });
  const content = releasedContent({
    goals: context.goals?.snapshot,
    cycleName: context.cycle.name,
    period: { from: context.cycle.periodFrom, to: context.cycle.periodTo },
    templateName: context.templateName,
    reviewee: names.get(review.personId) ?? '',
    reviewingManager: review.reviewingManagerPersonId ? names.get(review.reviewingManagerPersonId) ?? null : null,
    forms: context.forms,
    answers,
    sectionResults: context.developmentOnly ? [] : result.sections,
    labels: context.developmentOnly ? null : labels,
    summary: conclusion.summary,
    finalRating: final,
  });
  const [previous] = await ctx.tx.select({ number: performanceResultVersion.number }).from(performanceResultVersion)
    .where(and(eq(performanceResultVersion.organizationId, ctx.organization.id), eq(performanceResultVersion.reviewId, review.id)))
    .orderBy(desc(performanceResultVersion.number))
    .limit(1);
  const number = (previous?.number ?? 0) + 1;
  const { documentId, documentVersionId, acceptanceRequestId, acknowledgement } = await issueResultDocument(ctx, review, content, number);
  const now = ctx.clock.now();
  const assessedOn = today(ctx.clock, context.cycle.timeZone);
  const levels = assessedLevels(context.forms.manager, answers.manager);
  if (levels.length > 0) {
    await recordAssessments(ctx, {
      source: { kind: 'review_result', id: review.id, version: number },
      relationshipId: review.relationshipId,
      assessedOn,
      levels: levels.map(level => ({ competencyVersionId: level.competencyVersionId as Id, scaleVersionId: level.scaleVersionId as Id, level: level.level })),
    });
  }
  const resultVersionId = newId();
  await ctx.tx.insert(performanceResultVersion).values({
    id: resultVersionId,
    organizationId: ctx.organization.id,
    reviewId: review.id,
    number,
    conclusionId: conclusion.id,
    computedValue: context.developmentOnly ? null : result.value,
    suggestedCode: suggested?.code ?? null,
    decidedCode: conclusion.decidedCode,
    calibratedCode: ratings.calibrated,
    finalCode: final?.code ?? null,
    ratingOutcome: review.ratingOutcome ?? (context.developmentOnly ? 'not_applicable' : 'rated'),
    explanation: result.explanation,
    content,
    documentId,
    documentVersionId,
    acceptanceRequestId,
    releasedAt: now,
    releasedBy: ctx.actor.kind === 'user' ? ctx.actor.userId : ctx.actor.principalId,
  });
  if (context.definition.matrixId) await derivePlacement(ctx, { matrixId: context.definition.matrixId, resultVersionId,
    overall: final?.code ?? null, potential: ratings.potential, calibrated: changed(trail) }, review);
  await ctx.tx.update(performanceReview)
    .set({
      state: 'released',
      resultVersionId,
      acknowledgement,
      conversationHeldOn: input.conversationHeldOn,
      releasedAt: now,
      releasedBy: ctx.actor.kind === 'user' ? ctx.actor.userId : ctx.actor.principalId,
      updatedAt: now,
      version: review.version + 1,
    })
    .where(eq(performanceReview.id, review.id));
  await recordAuditEvent(ctx, {
    action: 'performance.review.released',
    subject: { kind: reviewKind, id: review.id, personId: review.personId, legalEntityId: review.legalEntityId, employmentRelationshipId: review.relationshipId },
    changes: [
      { table: performanceResultVersion, id: resultVersionId, fields: [{ column: performanceResultVersion.number, to: number }, performanceResultVersion.finalCode, performanceResultVersion.calibratedCode] },
      { table: performanceReview, id: review.id, fields: [{ column: performanceReview.state, from: 'ready', to: 'released' }] },
    ],
  });
  await publish(ctx, reviewReleased, {
    subject: { kind: reviewKind, id: review.id },
    legalEntityId: review.legalEntityId,
    data: { reviewId: review.id, relationshipId: review.relationshipId, resultVersionId, legalEntityId: review.legalEntityId },
  });
  await supersedeByReassessment(ctx, review.id, resultVersionId);
  return { reviewId: review.id, resultVersionId, number, documentId, acknowledgement };
}

/** The Reviewing Manager explicitly opens the change before release. */
export const openCalibrationChange = defineCommand('performance.openCalibrationChange', async (ctx, input: { reviewId: Id }) => {
  requirePermission(ctx, PERFORMANCE_PARTICIPATE);
  const reached = await readReview(ctx, input.reviewId);
  const review = await lockReview(ctx, input.reviewId);
  ctx.expectVersion(review.version);
  if (reached.role !== 'reviewing_manager' || !reached.actorPersonId || reached.actorPersonId !== review.reviewingManagerPersonId) throw refuse('no_access', 'not_reviewing_manager');
  if (review.state !== 'ready' || !review.conclusionId) throw refuse('domain_rule_violated', 'review_not_ready');
  await authorizeReviewingManager(ctx, review);
  if (!changed(await decisionsOf(ctx, review.conclusionId))) throw refuse('domain_rule_violated', 'calibration_review_state');
  await markCalibrationSeen(ctx, review, review.conclusionId, reached.actorPersonId);
  return { reviewId: review.id };
});

function conversationOf(value: unknown): LocalDate | null {
  if (value === null || value === undefined || value === '') return null;
  try {
    return LocalDate.parse(value as string);
  }
  catch {
    throw refuse('invalid_input', 'date_invalid', ['conversationHeldOn']);
  }
}

/**
 * Releases a ready review: its Reviewing Manager inside the release window, or HR from the window's
 * first day (send the review's version last read).
 */
export const releaseReview = defineCommand('performance.releaseReview', async (ctx, input: { reviewId: Id; conversationHeldOn?: LocalDate | null }): Promise<Released> => {
  if (!ctx.can(PERFORMANCE_PARTICIPATE) && !ctx.can(PERFORMANCE_MANAGE)) requirePermission(ctx, PERFORMANCE_MANAGE);
  const reached = await readReview(ctx, input.reviewId);
  const review = await lockReview(ctx, input.reviewId);
  ctx.expectVersion(review.version);
  if (review.state !== 'ready') throw refuse('domain_rule_violated', 'review_not_ready');
  const context = await reviewContext(ctx, review);
  const on = today(ctx.clock, context.cycle.timeZone);
  if (on < context.cycle.schedule.releaseFrom) throw refuse('domain_rule_violated', 'release_window_not_open', null, { from: context.cycle.schedule.releaseFrom });
  const conversationHeldOn = conversationOf(input.conversationHeldOn);
  if (reached.role === 'reviewing_manager') {
    if (context.definition.releaseMode !== 'manager_within_window') throw refuse('domain_rule_violated', 'released_by_hr');
    if (on > context.cycle.schedule.releaseUntil) throw refuse('domain_rule_violated', 'release_window_closed');
    await authorizeReviewingManager(ctx, review);
    return seal(ctx, review, context, { conversationHeldOn, capability: PERFORMANCE_PARTICIPATE });
  }
  if (reached.role !== 'hr' || !ctx.can(PERFORMANCE_MANAGE)) throw refuse('no_access', 'not_reviewing_manager');
  await authorizeHr(ctx, review);
  return seal(ctx, review, context, { conversationHeldOn, capability: PERFORMANCE_MANAGE });
});

/** HR releases every ready review of a cycle its Grant covers; the others are counted, not released. */
export const releaseCycle = defineCommand('performance.releaseCycle', async (ctx, input: { cycleId: Id }): Promise<{ readonly cycleId: Id; readonly released: number; readonly skipped: number }> => {
  requirePermission(ctx, PERFORMANCE_MANAGE);
  const ready = await ctx.tx.select().from(performanceReview)
    .where(and(eq(performanceReview.organizationId, ctx.organization.id), eq(performanceReview.cycleId, input.cycleId), eq(performanceReview.state, 'ready')));
  let released = 0;
  let skipped = 0;
  for (const candidate of ready) {
    const review = await lockReview(ctx, candidate.id);
    try {
      await authorizeHr(ctx, review);
    }
    catch (error) {
      if (error instanceof HuvelaError && error.code === 'no_access') {
        skipped += 1;
        continue;
      }
      throw error;
    }
    const context = await reviewContext(ctx, review);
    if (today(ctx.clock, context.cycle.timeZone) < context.cycle.schedule.releaseFrom) throw refuse('domain_rule_violated', 'release_window_not_open', null, { from: context.cycle.schedule.releaseFrom });
    await seal(ctx, review, context, { conversationHeldOn: null, capability: PERFORMANCE_MANAGE });
    released += 1;
  }
  if (released === 0) {
    await recordAuditEvent(ctx, { action: 'performance.cycle.release_attempted', subject: { kind: cycleKind, id: input.cycleId } });
  }
  return { cycleId: input.cycleId, released, skipped };
});

async function reviewOfReviewee(ctx: CommandContext, reviewId: Id): Promise<ReviewRow> {
  const reached = await readReview(ctx, reviewId);
  if (reached.role !== 'reviewee') throw notFound('performance_review');
  const review = await lockReview(ctx, reviewId);
  if (review.state !== 'released' || !review.resultVersionId) throw refuse('domain_rule_violated', 'review_not_released');
  const result = await resultVersionOf(ctx, review.resultVersionId);
  const { cycle } = await reviewContext(ctx, review);
  if (acknowledgementOn({ ...review, releasedAt: result.releasedAt }, today(ctx.clock, cycle.timeZone), cycle.schedule.acknowledgementDays) !== 'pending') throw refuse('domain_rule_violated', 'acknowledgement_closed');
  await authorizeSelf(ctx, review);
  return review;
}

export async function resultVersionOf(ctx: OperationContext, id: Id) {
  const [row] = await ctx.tx.select().from(performanceResultVersion)
    .where(and(eq(performanceResultVersion.organizationId, ctx.organization.id), eq(performanceResultVersion.id, id)));
  if (!row) throw notFound('performance_review');
  return row;
}

function replyOf(value: unknown): string | null {
  const text = typeof value === 'string' ? value.trim() : '';
  if (text.length > 5000) throw refuse('invalid_input', 'text_too_long', ['reply']);
  return text.length === 0 ? null : text;
}

/** The reviewee acknowledges the Result Document they were shown, with an optional reply. */
export const acknowledgeResult = defineCommand('performance.acknowledgeResult', async (ctx, input: {
  reviewId: Id;
  contentHash: string;
  confirmed: boolean;
  reply?: string | null;
  locale?: string | null;
}): Promise<{ readonly reviewId: Id; readonly acknowledgement: Acknowledgement }> => {
  requirePermission(ctx, PERFORMANCE_PARTICIPATE);
  const review = await reviewOfReviewee(ctx, input.reviewId);
  const reply = replyOf(input.reply);
  const version = await resultVersionOf(ctx, review.resultVersionId!);
  if (!version.acceptanceRequestId) throw refuse('domain_rule_violated', 'acknowledgement_closed');
  await acceptDocument(ctx, { requestId: version.acceptanceRequestId, contentHash: input.contentHash, confirmed: input.confirmed === true, locale: input.locale ?? null });
  const now = ctx.clock.now();
  await ctx.tx.update(performanceReview)
    .set({ acknowledgement: 'acknowledged', acknowledgementReply: reply, acknowledgedAt: now, updatedAt: now, version: review.version + 1 })
    .where(eq(performanceReview.id, review.id));
  await recordAuditEvent(ctx, {
    action: 'performance.result.acknowledged',
    subject: { kind: reviewKind, id: review.id, personId: review.personId, legalEntityId: review.legalEntityId, employmentRelationshipId: review.relationshipId },
    changes: [{ table: performanceReview, id: review.id, fields: [{ column: performanceReview.acknowledgement, from: 'pending', to: 'acknowledged' }, performanceReview.acknowledgementReply] }],
  });
  return { reviewId: review.id, acknowledgement: 'acknowledged' };
});

/** The reviewee declines to acknowledge, with an optional reply shown to the Reviewing Manager and HR. */
export const declineAcknowledgement = defineCommand('performance.declineAcknowledgement', async (ctx, input: { reviewId: Id; reply?: string | null }): Promise<{ readonly reviewId: Id; readonly acknowledgement: Acknowledgement }> => {
  requirePermission(ctx, PERFORMANCE_PARTICIPATE);
  const review = await reviewOfReviewee(ctx, input.reviewId);
  const reply = replyOf(input.reply);
  const version = await resultVersionOf(ctx, review.resultVersionId!);
  if (version.acceptanceRequestId) await withdrawAcceptanceFor(ctx, { requestId: version.acceptanceRequestId, reason: 'Declined by the reviewee' });
  const now = ctx.clock.now();
  await ctx.tx.update(performanceReview)
    .set({ acknowledgement: 'declined', acknowledgementReply: reply, acknowledgedAt: now, updatedAt: now, version: review.version + 1 })
    .where(eq(performanceReview.id, review.id));
  await recordAuditEvent(ctx, {
    action: 'performance.result.acknowledgement_declined',
    subject: { kind: reviewKind, id: review.id, personId: review.personId, legalEntityId: review.legalEntityId, employmentRelationshipId: review.relationshipId },
    changes: [{ table: performanceReview, id: review.id, fields: [{ column: performanceReview.acknowledgement, from: 'pending', to: 'declined' }, performanceReview.acknowledgementReply] }],
  });
  return { reviewId: review.id, acknowledgement: 'declined' };
});

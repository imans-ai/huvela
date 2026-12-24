/**
 * Answering a review's forms (ADR 0100), over identified Collections of the questionnaire engine
 * with drafts and revisions.
 *
 * - `form(ctx, { raterId })`: the viewer's own form, with the review's context, the draft to resume
 *   from, the answers already sent and, after HR returned it, the reason.
 * - `saveAnswers`: the server-side draft (identified answers resume on another device).
 * - `submitForm`: checks that the review is collecting and the cutoff has not passed in the cycle's
 *   zone, writes through the engine, and moves the review to `concluding` once every rater is done.
 * - `reopenSubmission`: the author takes back their own submission while the review collects.
 * - `returnSubmission` (`huvela.performance.manage`): HR hands a submission back with a reason,
 *   until release; a Conclusion built on it is voided and its approval cancelled.
 *
 * Every revision is kept by the engine; the latest is effective.
 */
import { and, eq } from 'drizzle-orm';
import { cancelCase } from '../../../kernel/approvals';
import { linkedPersonOf } from '../../../kernel/access';
import { recordAuditEvent } from '../../../kernel/audit';
import { type CommandContext, type OperationContext, defineCommand, defineQuery } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import { people } from '../../../kernel/people-port';
import { type AnswerValue, admissionToAnswer, collectionResponses, returnResponse, saveDraftAnswers, submitAnswers } from '../../../kernel/questionnaire';
import { type LocalDate, today } from '../../../kernel/time';
import { findCycle, reviewCycle } from '../cycles/cycles';
import { type ReviewState, performanceReview } from '../cycles/schema';
import { PERFORMANCE_MANAGE, PERFORMANCE_PARTICIPATE, notFound, raterKind, refuse, requirePermission, reviewKind } from '../templates/common';
import { type FormView, type Relation, isAnonymousRelation } from '../templates/domain/definition';
import { findTemplateVersion } from '../templates/templates';
import { authorizeHr, authorizeReviewingManager, authorizeSelf, lockReview, readOwnAnonymousRater } from './access';
import { type RaterState, performanceConclusion, performanceReviewForm, performanceReviewRater } from './schema';
import { NOTICE_VERSION, admitAnonymousRater, lockRater } from './raters';
import { advanceInput } from './work';
import { goalSnapshotOf } from './goal-snapshot';
import { reviewRecognition } from './ports';

export { TERMINAL_RATER_STATES } from './work';

type RaterRow = typeof performanceReviewRater.$inferSelect;
type ReviewRow = typeof performanceReview.$inferSelect;
type FormRow = typeof performanceReviewForm.$inferSelect;

/** Rater states after which a rater is done. */

export async function findRater(ctx: OperationContext, raterId: Id, options: { lock?: boolean } = {}): Promise<RaterRow> {
  const query = ctx.tx.select().from(performanceReviewRater)
    .where(and(eq(performanceReviewRater.organizationId, ctx.organization.id), eq(performanceReviewRater.id, raterId)));
  const [row] = await (options.lock ? query.for('update') : query);
  if (!row) throw notFound('performance_rater');
  return row;
}

/** One of the viewer's own forms; anyone else's is "not found". */
async function ownRater(ctx: OperationContext, raterId: Id, options: { lock?: boolean } = {}): Promise<RaterRow> {
  const personId = await linkedPersonOf(ctx);
  const row = await findRater(ctx, raterId, options);
  if (personId === null || row.personId !== personId) throw notFound('performance_rater');
  return row;
}

export async function findForm(ctx: OperationContext, formId: Id): Promise<FormRow> {
  const [row] = await ctx.tx.select().from(performanceReviewForm)
    .where(and(eq(performanceReviewForm.organizationId, ctx.organization.id), eq(performanceReviewForm.id, formId)));
  if (!row) throw notFound('performance_rater');
  return row;
}

export async function ratersOf(ctx: OperationContext, reviewId: Id): Promise<RaterRow[]> {
  return ctx.tx.select().from(performanceReviewRater)
    .where(and(eq(performanceReviewRater.organizationId, ctx.organization.id), eq(performanceReviewRater.reviewId, reviewId)));
}

/** The engine's reader for answers about a review: the access module checks the actor's rule over the reviewee. */
export const readerOf = (review: Pick<ReviewRow, 'personId' | 'relationshipId' | 'legalEntityId'>, capability = PERFORMANCE_PARTICIPATE) => ({
  capability,
  subject: { personId: review.personId, relationshipId: review.relationshipId, legalEntityId: review.legalEntityId },
});

/** A rater's effective answers, read under `capability`; `null` when not readable or not sent. */
export async function answersOf(ctx: OperationContext, review: ReviewRow, rater: RaterRow, capability = PERFORMANCE_PARTICIPATE): Promise<{ id: Id; answers: Readonly<Record<string, AnswerValue>> } | null> {
  if (isAnonymousRelation(rater.relation) || !rater.formId || rater.submittedCount === 0 || !ctx.can(capability)) return null;
  const form = await findForm(ctx, rater.formId);
  const [response] = await collectionResponses(ctx, {
    collectionId: form.collectionId,
    respondentPersonIds: [rater.personId],
    about: { kind: reviewKind, id: review.id },
    reader: readerOf(review, capability),
  });
  return response ? { id: response.id, answers: response.answers } : null;
}

export interface FormScreen {
  readonly raterId: Id;
  readonly reviewId: Id;
  readonly relation: Relation;
  readonly state: RaterState;
  readonly version: number;
  readonly reviewState: ReviewState;
  readonly cycleName: string;
  /** Whom the form is about (the viewer, for a self-review). */
  readonly reviewee: string;
  readonly due: LocalDate;
  readonly cutoff: LocalDate;
  readonly form: FormView;
  readonly goals: Awaited<ReturnType<typeof goalSnapshotOf>>;
  readonly recognitions: Awaited<ReturnType<typeof reviewRecognition>>;
  readonly selectedRecognitionIds: readonly Id[];
  readonly draft: { readonly answers: Readonly<Record<string, AnswerValue>>; readonly version: number } | null;
  /** The answers sent, while they are the effective revision. */
  readonly submitted: Readonly<Record<string, AnswerValue>> | null;
  /** Why HR handed the last submission back. */
  readonly returnedReason: string | null;
  /** Whether answers can be saved and sent now. */
  readonly editable: boolean;
  /** Whether the author may take a submission back now. */
  readonly reopenable: boolean;
  readonly notice: { readonly version: string; readonly acknowledged: boolean; readonly commentsToReviewee: 'verbatim' | 'manager_summary' } | null;
}

const writable = (rater: RaterRow) => rater.state === 'invited' || rater.state === 'in_progress';

async function recognitionsOf(ctx: OperationContext, rater: RaterRow, review: ReviewRow) {
  if (rater.relation !== 'self') return [];
  const cycle = await findCycle(ctx, review.cycleId);
  return reviewRecognition(ctx, { personId: review.personId, period: { from: cycle.periodFrom, to: cycle.periodTo } });
}

async function recognitionSelection(ctx: CommandContext, rater: RaterRow, review: ReviewRow, ids: readonly Id[] | undefined): Promise<Id[]> {
  if (ids === undefined) return rater.recognitionIds;
  if (ids.length === 0) return [];
  const eligible = new Set((await recognitionsOf(ctx, rater, review)).map(item => item.id));
  if (ids.some(id => !eligible.has(id))) throw refuse('invalid_input', 'recognition_not_available', ['recognitionIds']);
  return [...new Set(ids)];
}

/** The viewer's own form with its draft and context. */
export const form = defineQuery('performance.form', async (ctx, input: { raterId: Id }): Promise<FormScreen> => {
  requirePermission(ctx, PERFORMANCE_PARTICIPATE);
  const rater = await ownRater(ctx, input.raterId);
  if (!rater.formId || rater.state === 'proposed' || rater.state === 'not_included') throw notFound('performance_rater');
  const [review] = await ctx.tx.select().from(performanceReview)
    .where(and(eq(performanceReview.organizationId, ctx.organization.id), eq(performanceReview.id, rater.reviewId)));
  if (!review) throw notFound('performance_review');
  const cycle = reviewCycle(await findCycle(ctx, review.cycleId), review);
  const formRow = await findForm(ctx, rater.formId);
  const anonymous = isAnonymousRelation(rater.relation);
  if (anonymous) await readOwnAnonymousRater(ctx, rater);
  const definition = anonymous ? (await findTemplateVersion(ctx, cycle.templateVersionId)).definition : null;
  const admission = rater.admissionId && writable(rater) ? await admissionToAnswer(ctx, { admissionId: rater.admissionId }) : null;
  const sent = rater.state === 'submitted' ? await answersOf(ctx, review, rater) : null;
  const names = await people(ctx).displayNames(ctx, { personIds: [review.personId], purpose: 'everyday' });
  const open = review.state === 'collecting' && today(ctx.clock, cycle.timeZone) <= cycle.schedule.answeringCutoff;
  const recognitions = await recognitionsOf(ctx, rater, review);
  const selected = new Set(rater.recognitionIds);
  return {
    raterId: rater.id,
    reviewId: review.id,
    relation: rater.relation,
    state: rater.state,
    version: rater.version,
    reviewState: review.state,
    cycleName: cycle.name,
    reviewee: names.get(review.personId) ?? '',
    due: cycle.schedule.answeringDue as LocalDate,
    cutoff: cycle.schedule.answeringCutoff as LocalDate,
    form: { ...formRow.form, relation: rater.relation, sections: anonymous && rater.noticeVersion !== NOTICE_VERSION ? [] : formRow.form.sections },
    goals: anonymous ? null : await goalSnapshotOf(ctx, review.id),
    recognitions,
    selectedRecognitionIds: recognitions.filter(item => selected.has(item.id)).map(item => item.id),
    draft: admission?.draft ? { answers: admission.draft.answers, version: admission.draft.version } : null,
    submitted: sent?.answers ?? null,
    returnedReason: rater.returnedReason ?? null,
    editable: open && writable(rater) && (!anonymous || rater.noticeVersion === NOTICE_VERSION),
    reopenable: !anonymous && open && rater.state === 'submitted',
    notice: definition ? { version: NOTICE_VERSION, acknowledged: rater.noticeVersion === NOTICE_VERSION, commentsToReviewee: definition.commentsToReviewee ?? 'verbatim' } : null,
  };
});

async function reviewFor(ctx: CommandContext, rater: RaterRow): Promise<ReviewRow> {
  return lockReview(ctx, rater.reviewId);
}

/** The author's check for their own form: the self rule for a self-review, the reporting line for the manager's. */
async function authorizeAuthor(ctx: CommandContext, rater: RaterRow, review: ReviewRow): Promise<void> {
  if (rater.relation === 'self') await authorizeSelf(ctx, review);
  else if (rater.relation === 'manager') await authorizeReviewingManager(ctx, review);
  else await readOwnAnonymousRater(ctx, rater);
}

async function assertAnswering(ctx: CommandContext, review: ReviewRow): Promise<void> {
  if (review.state !== 'collecting') throw refuse('domain_rule_violated', 'review_not_collecting');
  const cycle = reviewCycle(await findCycle(ctx, review.cycleId), review);
  if (today(ctx.clock, cycle.timeZone) > cycle.schedule.answeringCutoff) throw refuse('domain_rule_violated', 'cutoff_passed', null, { cutoff: cycle.schedule.answeringCutoff });
}

/** Saves the viewer's unsent answers (send the draft's version last read, 0 for none). */
export const saveAnswers = defineCommand('performance.saveAnswers', async (ctx, input: {
  raterId: Id;
  answers: Readonly<Record<string, AnswerValue>>;
  expectedVersion: number;
  recognitionIds?: readonly Id[];
}): Promise<{ readonly raterId: Id; readonly draftVersion: number; readonly savedAt: string }> => {
  requirePermission(ctx, PERFORMANCE_PARTICIPATE);
  const rater = await ownRater(ctx, input.raterId, { lock: true });
  if (isAnonymousRelation(rater.relation)) throw refuse('domain_rule_violated', 'no_anonymous_drafts');
  if (!writable(rater) || !rater.admissionId) throw refuse('domain_rule_violated', 'form_not_open');
  const review = await reviewFor(ctx, rater);
  await assertAnswering(ctx, review);
  await authorizeAuthor(ctx, rater, review);
  const recognitionIds = await recognitionSelection(ctx, rater, review, input.recognitionIds);
  const draft = await saveDraftAnswers(ctx, { admissionId: rater.admissionId, answers: input.answers ?? {}, expectedVersion: input.expectedVersion });
  if (recognitionIds !== rater.recognitionIds) {
    await ctx.tx.update(performanceReviewRater).set({ recognitionIds }).where(eq(performanceReviewRater.id, rater.id));
    await recordAuditEvent(ctx, {
      action: 'performance.form.recognition_selected',
      subject: { kind: raterKind, id: rater.id, personId: review.personId },
      changes: [{ table: performanceReviewRater, id: rater.id, fields: [performanceReviewRater.recognitionIds] }],
    });
  }
  if (rater.state === 'invited') {
    await ctx.tx.update(performanceReviewRater).set({ state: 'in_progress', version: rater.version + 1 }).where(eq(performanceReviewRater.id, rater.id));
    await recordAuditEvent(ctx, {
      action: 'performance.rater.started',
      subject: { kind: raterKind, id: rater.id, personId: review.personId },
      changes: [{ table: performanceReviewRater, id: rater.id, fields: [{ column: performanceReviewRater.state, from: 'invited', to: 'in_progress' }] }],
    });
  }
  return { raterId: rater.id, draftVersion: draft.version, savedAt: draft.savedAt };
});

export interface Submitted {
  readonly raterId: Id;
  readonly state: RaterState;
  readonly reviewState: ReviewState;
}

/** Sends the viewer's answers once (an idempotency key makes a retry safe); `invalid_input` names what is missing. */
export const submitForm = defineCommand('performance.submitForm', async (ctx, input: { raterId: Id; answers: Readonly<Record<string, AnswerValue>>; recognitionIds?: readonly Id[] }): Promise<Submitted> => {
  requirePermission(ctx, PERFORMANCE_PARTICIPATE);
  const { rater, review } = await lockRater(ctx, input.raterId);
  if (await linkedPersonOf(ctx) !== rater.personId) throw notFound('performance_rater');
  const anonymous = isAnonymousRelation(rater.relation);
  if (!writable(rater) || (!anonymous && !rater.admissionId)) throw refuse('domain_rule_violated', 'form_not_open');
  if (anonymous && rater.noticeVersion !== NOTICE_VERSION) throw refuse('domain_rule_violated', 'notice_required');
  await assertAnswering(ctx, review);
  await authorizeAuthor(ctx, rater, review);
  const recognitionIds = await recognitionSelection(ctx, rater, review, input.recognitionIds);
  const admissionId = anonymous ? (await admitAnonymousRater(ctx, rater)).id : rater.admissionId!;
  await submitAnswers(ctx, { admissionId, answers: input.answers ?? {} });
  await ctx.tx.update(performanceReviewRater)
    .set({ state: 'submitted', admissionId, recognitionIds, submittedCount: rater.submittedCount + 1, submittedAt: anonymous ? null : ctx.clock.now(), returnedReason: null, version: rater.version + 1 })
    .where(eq(performanceReviewRater.id, rater.id));
  await recordAuditEvent(ctx, {
    action: 'performance.form.submitted',
    subject: { kind: raterKind, id: rater.id, personId: review.personId, legalEntityId: review.legalEntityId, employmentRelationshipId: review.relationshipId },
    changes: [{ table: performanceReviewRater, id: rater.id, fields: [{ column: performanceReviewRater.state, from: rater.state, to: 'submitted' }, ...(input.recognitionIds === undefined ? [] : [performanceReviewRater.recognitionIds])] }],
  });
  const reviewState = await advanceInput(ctx, review);
  return { raterId: rater.id, state: 'submitted', reviewState };
});

/** Hands a submission back through the engine and reopens the rater's form. */
async function handBack(ctx: CommandContext, review: ReviewRow, rater: RaterRow, reason: string, capability = PERFORMANCE_PARTICIPATE): Promise<void> {
  if (isAnonymousRelation(rater.relation)) throw refuse('domain_rule_violated', 'anonymous_answer_final');
  const sent = await answersOf(ctx, review, rater, capability);
  if (!sent) throw refuse('domain_rule_violated', 'nothing_submitted');
  await returnResponse(ctx, { responseId: sent.id, reason });
}

/** The author takes back their own submission while the review is still collecting. */
export const reopenSubmission = defineCommand('performance.reopenSubmission', async (ctx, input: { raterId: Id }): Promise<Submitted> => {
  requirePermission(ctx, PERFORMANCE_PARTICIPATE);
  const rater = await ownRater(ctx, input.raterId, { lock: true });
  if (rater.state !== 'submitted') throw refuse('domain_rule_violated', 'nothing_submitted');
  const review = await reviewFor(ctx, rater);
  await assertAnswering(ctx, review);
  await authorizeAuthor(ctx, rater, review);
  await handBack(ctx, review, rater, 'Reopened by its author');
  await ctx.tx.update(performanceReviewRater).set({ state: 'in_progress', version: rater.version + 1 }).where(eq(performanceReviewRater.id, rater.id));
  await recordAuditEvent(ctx, {
    action: 'performance.form.reopened',
    subject: { kind: raterKind, id: rater.id, personId: review.personId },
    changes: [{ table: performanceReviewRater, id: rater.id, fields: [{ column: performanceReviewRater.state, from: 'submitted', to: 'in_progress' }] }],
  });
  return { raterId: rater.id, state: 'in_progress', reviewState: review.state };
});

const RETURNABLE: readonly ReviewState[] = ['collecting', 'concluding', 'ready'];

/**
 * HR hands a submission back with a reason, until release (send the rater's version last read). The
 * review returns to `collecting`; a Conclusion built on the input is voided and its approval
 * cancelled.
 */
export const returnSubmission = defineCommand('performance.returnSubmission', async (ctx, input: { raterId: Id; reason: string }): Promise<Submitted> => {
  requirePermission(ctx, PERFORMANCE_MANAGE);
  const reason = typeof input.reason === 'string' ? input.reason.trim() : '';
  if (reason.length === 0 || reason.length > 1000) throw refuse('invalid_input', 'reason_required', ['reason']);
  const rater = await findRater(ctx, input.raterId, { lock: true });
  ctx.expectVersion(rater.version);
  const review = await reviewFor(ctx, rater);
  await authorizeHr(ctx, review);
  if (!RETURNABLE.includes(review.state)) throw refuse('domain_rule_violated', 'review_released');
  if (rater.state !== 'submitted') throw refuse('domain_rule_violated', 'nothing_submitted');
  await handBack(ctx, review, rater, reason, PERFORMANCE_MANAGE);
  await ctx.tx.update(performanceReviewRater)
    .set({ state: 'in_progress', returnedReason: reason, version: rater.version + 1 })
    .where(eq(performanceReviewRater.id, rater.id));
  const voided = review.conclusionId;
  const awaiting = review.conclusionState === 'awaiting_approval';
  await ctx.tx.update(performanceReview)
    .set({ state: 'collecting', conclusionId: null, conclusionState: 'none', ratingOutcome: null, updatedAt: ctx.clock.now(), version: review.version + 1 })
    .where(eq(performanceReview.id, review.id));
  await recordAuditEvent(ctx, {
    action: 'performance.form.returned',
    subject: { kind: raterKind, id: rater.id, personId: review.personId, legalEntityId: review.legalEntityId, employmentRelationshipId: review.relationshipId },
    reason,
    changes: [
      { table: performanceReviewRater, id: rater.id, fields: [{ column: performanceReviewRater.state, from: 'submitted', to: 'in_progress' }] },
      { table: performanceReview, id: review.id, fields: [{ column: performanceReview.state, from: review.state, to: 'collecting' }] },
    ],
  });
  if (voided && awaiting) {
    const [conclusion] = await ctx.tx.select({ caseId: performanceConclusion.approvalCaseId }).from(performanceConclusion)
      .where(and(eq(performanceConclusion.organizationId, ctx.organization.id), eq(performanceConclusion.id, voided)));
    if (conclusion?.caseId) await cancelCase(ctx, { caseId: conclusion.caseId, reason: 'A submission the Conclusion was built on was returned' });
  }
  return { raterId: rater.id, state: 'in_progress', reviewState: 'collecting' };
});

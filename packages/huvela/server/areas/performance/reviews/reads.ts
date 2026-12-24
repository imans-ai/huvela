/**
 * The reads of the `reviews` group. Every read takes the request
 * context and returns only what the actor may see: the access module decides which reviews a rule
 * reaches, and `projectReview` which parts the actor's role sees at the review's stage. There is no
 * unfiltered variant.
 *
 * - `review(ctx, { reviewId })`: the `ReviewView` of one review for the actor's role.
 * - `myWork(ctx)`: forms to write, Conclusions to write and results to release, in due order,
 *   including reviews the actor conducts for people who no longer report to them.
 * - `myReviews(ctx)`: the actor's own reviews with their stage, and their results once released.
 * - `teamReviews(ctx)`: the reviews the actor conducts (Reviewing Manager), with their progress.
 * - `history(ctx, { personId })`: per released review the viewer may see, the Result Summary.
 * - `explanation(ctx, { reviewId })`: the Result Explanation for the Reviewing Manager (from the
 *   Conclusion on) and HR; never for the reviewee in the product.
 */
import { and, asc, desc, eq, inArray } from 'drizzle-orm';
import { linkedPersonOf, readWithAccess } from '../../../kernel/access';
import { acceptanceToShow } from '../../../kernel/documents';
import { HuvelaError } from '../../../kernel/errors';
import { type OperationContext, defineQuery } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import { people } from '../../../kernel/people-port';
import type { AnswerValue } from '../../../kernel/questionnaire';
import { type Instant, type LocalDate, today } from '../../../kernel/time';
import { grantedTalent } from '../calibration/reads';
import { changed, decisionsOf, effectiveRatings, hasSeenCalibration } from '../calibration/decisions';
import { findCycle, reviewCycle } from '../cycles/cycles';
import { type Acknowledgement, type ConclusionState, type ReviewFlag, type ReviewState, performanceCycle, performanceReview } from '../cycles/schema';
import {
  type LocalizedText, PERFORMANCE_PARTICIPATE, PERFORMANCE_VIEW, notFound, requirePermission, reviewKind,
} from '../templates/common';
import type { FormView, Relation } from '../templates/domain/definition';
import { findTemplateVersion } from '../templates/templates';
import { potentialScaleOf } from '../templates/talent';
import type { RatingLabel } from '../templates/domain/scale';
import { readReview } from './access';
import { type ReviewContext, raterOf, relationAnswers, reviewContext } from './context';
import { type ReviewPart, type ReviewRole, projectReview } from './domain/projection';
import { type ReleasedContent, scoringInputOf } from './domain/result';
import { anonymousInput } from './anonymous';
import { formItems, isAnonymousRelation } from '../templates/domain/definition';
import { PERFORMANCE_MODERATE } from '../feedback';
import { type Explanation, classify, computeResult } from './domain/score';
import { acknowledgementOn } from './release';
import { CONTEST_DECIDE, RESULTS_AMEND, activeContest, reassessmentOf } from './results';
import { contestDeadline } from './contest';
import { type RaterState, performanceConclusion, performanceResultContest, performanceResultVersion, performanceReviewRater } from './schema';
import { pendingApprovals } from '../../../kernel/approvals';

type ReviewRow = typeof performanceReview.$inferSelect;

export interface LabelView {
  readonly code: string;
  readonly name: LocalizedText;
}

export interface AnswerBlock {
  readonly form: FormView;
  readonly answers: Readonly<Record<string, AnswerValue>> | null;
  /** `not_available`: the Person had no user account. */
  readonly state: RaterState;
}

export interface ReviewView {
  readonly anonymous: (NonNullable<Awaited<ReturnType<typeof anonymousInput>>> & {
    readonly canRedact: boolean;
    readonly items: Readonly<Record<string, Readonly<Record<string, string>>>>;
  }) | null;
  readonly nominations: {
    readonly relations: readonly ('peer' | 'other')[];
    readonly answered: number;
    readonly added: number;
    readonly rows: readonly { id: Id; displayName: string; relation: Relation; state: string; version: number; declineReason: string | null }[];
  } | null;
  readonly id: Id;
  readonly version: number;
  readonly role: ReviewRole;
  readonly parts: readonly ReviewPart[];
  readonly state: ReviewState;
  readonly cycle: {
    readonly id: Id;
    readonly name: string;
    readonly period: { readonly from: LocalDate; readonly to: LocalDate };
    readonly answeringDue: string;
    readonly answeringCutoff: string;
    readonly conclusionDue: string;
    readonly releaseFrom: string;
    readonly releaseUntil: string;
  };
  readonly template: { readonly name: LocalizedText; readonly number: number; readonly developmentOnly: boolean; readonly releaseMode: string };
  readonly reviewee: { readonly personId: Id; readonly displayName: string };
  readonly reviewingManager: { readonly personId: Id; readonly displayName: string } | null;
  /** The actor's own form on this review, if they have one. */
  readonly ownRater: { readonly id: Id; readonly relation: Relation; readonly state: RaterState } | null;
  readonly flags: readonly ReviewFlag[] | null;
  /** Who answered; `version` is what HR sends to return a submission. */
  readonly raters: readonly { readonly id: Id; readonly relation: Relation; readonly displayName: string; readonly state: RaterState; readonly submittedAt: Instant | null; readonly version: number }[] | null;
  readonly selfAnswers: AnswerBlock | null;
  readonly managerAnswers: AnswerBlock | null;
  /** The Computed Value and the suggestion (never for the reviewee). */
  readonly computed: { readonly value: string | null; readonly suggested: LabelView | null } | null;
  readonly goals: Awaited<ReturnType<typeof reviewContext>>['goals'];
  /** The labels a Decided Rating is chosen from, lowest first. */
  readonly scale: readonly RatingLabel[] | null;
  readonly conclusion: {
    readonly revision: number;
    readonly summary: string;
    readonly decided: LabelView | null;
    readonly justification: string | null;
    readonly state: ConclusionState;
    readonly submittedAt: Instant;
  } | null;
  readonly conclusionState: ConclusionState | null;
  readonly potential?: {
    readonly items: readonly { id: string; text: LocalizedText }[];
    readonly labels: readonly LabelView[];
    readonly entry: typeof performanceConclusion.$inferSelect['potential'];
    readonly calibrated: string | null;
  } | null;
  readonly calibration?: { readonly overall: LabelView | null; readonly changed: boolean; readonly needsOpening: boolean; readonly returnedReason: string | null; readonly waived: boolean } | null;
  readonly potentialRecorded?: boolean;
  readonly result: {
    readonly number: number;
    readonly content: ReleasedContent;
    readonly releasedAt: Instant;
    readonly documentId: Id | null;
  } | null;
  readonly acknowledgement: {
    readonly state: Acknowledgement | null;
    readonly reply: string | null;
    readonly acknowledgedAt: Instant | null;
    readonly conversationHeldOn: LocalDate | null;
    /** What the reviewee's acknowledgement screen sends back (the reviewee only, while pending). */
    readonly acceptance: { readonly requestId: Id; readonly contentHash: string; readonly statement: string } | null;
  } | null;
  readonly resultActions: {
    readonly contest: { readonly deadline: LocalDate; readonly canOpen: boolean } | null;
    readonly latestContest: { readonly caseId: Id; readonly ground: string; readonly text: string; readonly state: string; readonly reasoning: string | null;
      readonly files: readonly { readonly id: Id; readonly versionId: Id; readonly name: string }[] | null; readonly reassessmentReviewId: Id | null; } | null;
    readonly decidingVersion: number | null;
    readonly canAmend: boolean;
  } | null;
  /** The line manager's Result Summary after release. */
  readonly resultSummary: { readonly finalRating: LabelView | null; readonly summary: string; readonly releasedAt: Instant } | null;
}

const labelOf = (labels: readonly RatingLabel[] | null | undefined, code: string | null | undefined): LabelView | null => {
  const found = code ? labels?.find(label => label.code === code) : null;
  return found ? { code: found.code, name: found.name } : null;
};

async function latestResult(ctx: OperationContext, review: ReviewRow) {
  if (!review.resultVersionId) return null;
  const [row] = await ctx.tx.select().from(performanceResultVersion)
    .where(and(eq(performanceResultVersion.organizationId, ctx.organization.id), eq(performanceResultVersion.id, review.resultVersionId)));
  return row ?? null;
}

async function conclusionOf(ctx: OperationContext, review: ReviewRow) {
  if (!review.conclusionId) return null;
  const [row] = await ctx.tx.select().from(performanceConclusion)
    .where(and(eq(performanceConclusion.organizationId, ctx.organization.id), eq(performanceConclusion.id, review.conclusionId)));
  return row ?? null;
}

const readCapability = (role: ReviewRole) => (role === 'hr' ? PERFORMANCE_VIEW : PERFORMANCE_PARTICIPATE);

function block(context: ReviewContext, relation: Relation, answers: Readonly<Record<string, unknown>> | null | undefined): AnswerBlock | null {
  const rater = raterOf(context, relation);
  const form = context.forms[relation];
  if (!rater || !form) return null;
  return { form, answers: (answers ?? null) as Readonly<Record<string, AnswerValue>> | null, state: rater.state };
}

/** One review as the actor's role sees it at its stage. */
export const review = defineQuery('performance.review', async (ctx, input: { reviewId: Id }): Promise<ReviewView> => {
  if (!ctx.can(PERFORMANCE_PARTICIPATE) && !ctx.can(PERFORMANCE_VIEW)) requirePermission(ctx, PERFORMANCE_PARTICIPATE);
  const { row, role, actorPersonId, allowedBy } = await readReview(ctx, input.reviewId);
  const context = await reviewContext(ctx, row);
  const conclusion = await conclusionOf(ctx, row);
  const self = raterOf(context, 'self');
  const manager = raterOf(context, 'manager');
  const parts = projectReview({
    role,
    state: row.state,
    developmentOnly: context.developmentOnly,
    selfSubmitted: self?.state === 'submitted',
    managerSubmitted: manager?.state === 'submitted',
    concluded: conclusion !== null,
  });
  const has = (part: ReviewPart) => parts.has(part);
  const operator = role === 'hr' || role === 'reviewing_manager';
  const potentialSection = context.definition.sections.find(section => section.instrument === 'potential');
  const trail = operator && conclusion ? await decisionsOf(ctx, conclusion.id) : [];
  const ratings = conclusion && operator ? effectiveRatings(conclusion, trail) : null;
  let potential: ReviewView['potential'] = null;
  if (potentialSection && context.definition.potentialScaleId) {
    const labels = (await potentialScaleOf(ctx, context.definition.potentialScaleId)).labels;
    if (role === 'hr' && conclusion) {
      const [result] = await grantedTalent(ctx, eq(performanceReview.id, row.id), async () => ({ entry: conclusion.potential, calibrated: ratings?.potential ?? null, items: potentialSection.items, labels }));
      potential = result ?? null;
    }
    else if (role === 'reviewing_manager') {
      // The RM can enter a new Conclusion; an existing entry is readable only by its author,
      // through the Reviewing Manager involvement rule (including the kernel's talent class gate).
      let entry: typeof performanceConclusion.$inferSelect['potential'] = null;
      if (conclusion && conclusion.authorPersonId === actorPersonId) {
        const [visible] = await readWithAccess(ctx, {
          capability: PERFORMANCE_PARTICIPATE, subjectKind: reviewKind, subject: reviewSubject,
          tables: [performanceReview, performanceConclusion], fields: { entry: ['talent'] },
          query: ({ where, select }) => ctx.tx.select({ id: performanceReview.id, entry: performanceConclusion.potential, ...select }).from(performanceReview)
            .innerJoin(performanceConclusion, and(eq(performanceConclusion.organizationId, performanceReview.organizationId), eq(performanceConclusion.id, performanceReview.conclusionId)))
            .where(and(where, eq(performanceReview.organizationId, ctx.organization.id), eq(performanceReview.id, row.id), eq(performanceConclusion.authorPersonId, actorPersonId))),
        });
        if (visible?.accessInvolvement?.role === 'reviewing_manager') entry = visible.entry ?? null;
      }
      potential = { items: potentialSection.items, labels, entry, calibrated: entry ? ratings?.potential ?? null : null };
    }
  }
  const anonymous = operator || (role === 'reviewee' && row.state === 'released') ? await anonymousInput(ctx, context) : null;
  const needsAnswers = has('self_answers') || has('manager_answers') || has('computed');
  const answers = needsAnswers ? await relationAnswers(ctx, context, readCapability(role)) : {};
  const labels = context.scale?.labels ?? null;
  let computed: ReviewView['computed'] = null;
  if (has('computed')) {
    const result = computeResult(scoringInputOf({ definition: context.definition, forms: context.forms, goals: context.goals?.snapshot, answers, anonymous }));
    const suggested = labels ? classify(result.value, labels) : null;
    computed = { value: result.value, suggested: suggested ? { code: suggested.code, name: suggested.name } : null };
  }
  const personIds = [row.personId, ...(row.reviewingManagerPersonId ? [row.reviewingManagerPersonId] : []), ...context.raters.map(rater => rater.personId)];
  const names = await people(ctx).displayNames(ctx, { personIds: [...new Set(personIds)], purpose: 'everyday' });
  const result = has('result_document') || has('result_summary') ? await latestResult(ctx, row) : null;
  const own = context.raters.find(rater => rater.personId === actorPersonId && ((role === 'reviewee' && rater.relation === 'self') || (role === 'reviewing_manager' && rater.relation === 'manager')));
  const on = today(ctx.clock, context.cycle.timeZone);
  let resultActions: ReviewView['resultActions'] = null;
  if (result && (role === 'reviewee' || role === 'hr')) {
    const deadline = await contestDeadline(ctx, row, result);
    const open = await activeContest(ctx, result.id);
    const reassessment = await reassessmentOf(ctx, result.id);
    const [latestContest] = await ctx.tx.select({ caseId: performanceResultContest.caseId, ground: performanceResultContest.ground, text: performanceResultContest.text,
      state: performanceResultContest.state, reasoning: performanceResultContest.reasoning, files: performanceResultContest.files,
      reassessmentReviewId: performanceResultContest.reassessmentReviewId }).from(performanceResultContest)
      .where(and(eq(performanceResultContest.organizationId, ctx.organization.id), eq(performanceResultContest.reviewId, row.id)))
      .orderBy(desc(performanceResultContest.openedAt), desc(performanceResultContest.id)).limit(1);
    resultActions = {
      contest: role === 'reviewee' ? { deadline, canOpen: !open && !reassessment && on <= deadline } : null,
      latestContest: latestContest ?? null,
      decidingVersion: role === 'hr' && open && ctx.can(CONTEST_DECIDE) ? (await pendingApprovals(ctx, {})).find(step => step.caseId === open.caseId)?.version ?? null : null,
      canAmend: role === 'hr' && !open && !reassessment && ctx.can(RESULTS_AMEND),
    };
  }
  let acceptance: NonNullable<ReviewView['acknowledgement']>['acceptance'] = null;
  const acknowledgementState = acknowledgementOn({ ...row, releasedAt: result?.releasedAt ?? row.releasedAt }, on, context.cycle.schedule.acknowledgementDays);
  if (role === 'reviewee' && has('acknowledgement') && acknowledgementState === 'pending' && result?.acceptanceRequestId) {
    const shown = await acceptanceToShow(ctx, { requestId: result.acceptanceRequestId });
    acceptance = { requestId: result.acceptanceRequestId, contentHash: shown.contentHash, statement: shown.statement };
  }
  return {
    anonymous: anonymous && context.anonymousForm
      ? {
          ...anonymous,
          canRedact: role === 'hr' && ctx.can(PERFORMANCE_MODERATE),
          items: Object.fromEntries(formItems(context.anonymousForm.form).map(item => [item.id, item.text])),
          texts: role === 'reviewee' && context.definition.commentsToReviewee === 'manager_summary' ? [] : anonymous.texts,
        }
      : null,
    nominations: context.anonymousForm && (operator || role === 'reviewee')
      ? {
          relations: context.definition.relations.filter((relation): relation is 'peer' | 'other' => relation === 'peer' || relation === 'other'),
          answered: context.raters.filter(rater => isAnonymousRelation(rater.relation) && rater.state === 'submitted').length,
          added: context.raters.filter(rater => isAnonymousRelation(rater.relation) && rater.source !== 'nominated_by_reviewee' && !['withdrawn', 'not_included'].includes(rater.state)).length,
          rows: context.raters.filter(rater => isAnonymousRelation(rater.relation) && (operator || rater.source === 'nominated_by_reviewee')).map(rater => ({
            id: rater.id, displayName: names.get(rater.personId) ?? '', relation: rater.relation, version: operator ? rater.version : 0,
            state: operator ? rater.state : ['not_included', 'withdrawn'].includes(rater.state) ? 'not_included' : rater.state === 'proposed' ? 'proposed' : 'confirmed',
            declineReason: operator ? rater.declineReason : null,
          })),
        }
      : null,
    id: row.id,
    version: row.version,
    role,
    parts: [...parts],
    state: row.state,
    cycle: {
      id: context.cycle.id,
      name: context.cycle.name,
      period: { from: context.cycle.periodFrom, to: context.cycle.periodTo },
      answeringDue: context.cycle.schedule.answeringDue,
      answeringCutoff: context.cycle.schedule.answeringCutoff,
      conclusionDue: context.cycle.schedule.conclusionDue,
      releaseFrom: context.cycle.schedule.releaseFrom,
      releaseUntil: context.cycle.schedule.releaseUntil,
    },
    template: { name: context.templateName, number: context.templateVersionNumber, developmentOnly: context.developmentOnly, releaseMode: context.definition.releaseMode },
    goals: operator || role === 'reviewee' ? context.goals : null,
    reviewee: { personId: row.personId, displayName: names.get(row.personId) ?? '' },
    reviewingManager: row.reviewingManagerPersonId ? { personId: row.reviewingManagerPersonId, displayName: names.get(row.reviewingManagerPersonId) ?? '' } : null,
    ownRater: own ? { id: own.id, relation: own.relation, state: own.state } : null,
    flags: role === 'hr' || role === 'reviewing_manager' ? row.flags : null,
    raters: has('raters')
      ? context.raters.filter(rater => !isAnonymousRelation(rater.relation)).map(rater => ({ id: rater.id, relation: rater.relation, displayName: names.get(rater.personId) ?? '', state: rater.state, submittedAt: rater.submittedAt ?? null, version: rater.version }))
      : null,
    selfAnswers: has('self_answers') ? block(context, 'self', answers.self) : null,
    managerAnswers: has('manager_answers') ? block(context, 'manager', answers.manager) : null,
    computed,
    scale: has('conclusion_form') || has('computed') || has('conclusion') ? labels : null,
    conclusion: has('conclusion') && conclusion
      ? {
          revision: conclusion.revision,
          summary: conclusion.summary,
          decided: labelOf(labels, conclusion.decidedCode),
          justification: conclusion.justification ?? null,
          state: row.conclusionState,
          submittedAt: conclusion.submittedAt,
        }
      : null,
    conclusionState: role === 'reviewing_manager' || role === 'hr' ? row.conclusionState : null,
    potential,
    potentialRecorded: allowedBy.rule !== 'break_glass' && role === 'reviewee' && Boolean(potentialSection),
    calibration: trail.length > 0
      ? {
          overall: labelOf(labels, ratings?.calibrated), changed: changed(trail),
          needsOpening: row.state === 'ready' && changed(trail) && !(await hasSeenCalibration(ctx, row, conclusion!.id)),
          returnedReason: role === 'reviewing_manager' ? trail.find(entry => entry.action === 'sent_back')?.reason ?? null : null,
          waived: trail.some(entry => entry.action === 'waived'),
        }
      : null,
    result: has('result_document') && result
      ? { number: result.number, content: result.content, releasedAt: result.releasedAt, documentId: result.documentId ?? null }
      : null,
    resultActions,
    acknowledgement: has('acknowledgement')
      ? {
          state: acknowledgementState,
          reply: row.acknowledgementReply ?? null,
          acknowledgedAt: row.acknowledgedAt ?? null,
          conversationHeldOn: row.conversationHeldOn ?? null,
          acceptance,
        }
      : null,
    resultSummary: has('result_summary') && result
      ? { finalRating: labelOf(labels, result.finalCode), summary: result.content.conclusion.summary, releasedAt: result.releasedAt }
      : null,
  };
});

/** The Result Explanation of a review, for its Reviewing Manager from the Conclusion on, and HR. */
export const explanation = defineQuery('performance.explanation', async (ctx, input: { reviewId: Id }): Promise<Explanation> => {
  if (!ctx.can(PERFORMANCE_PARTICIPATE) && !ctx.can(PERFORMANCE_VIEW)) requirePermission(ctx, PERFORMANCE_VIEW);
  const { row, role } = await readReview(ctx, input.reviewId);
  const context = await reviewContext(ctx, row);
  const parts = projectReview({
    role,
    state: row.state,
    developmentOnly: context.developmentOnly,
    selfSubmitted: raterOf(context, 'self')?.state === 'submitted',
    managerSubmitted: raterOf(context, 'manager')?.state === 'submitted',
    concluded: row.conclusionId !== null,
  });
  if (!parts.has('computed')) throw notFound('performance_review');
  const stored = await latestResult(ctx, row);
  if (stored) return stored.explanation;
  const answers = await relationAnswers(ctx, context, readCapability(role));
  return computeResult(scoringInputOf({ definition: context.definition, forms: context.forms, goals: context.goals?.snapshot, answers, anonymous: await anonymousInput(ctx, context) })).explanation;
});

// ---------------------------------------------------------------------------------------------
// Lists

export interface WorkItem {
  readonly kind: 'form' | 'conclusion' | 'release';
  readonly reviewId: Id;
  /** The form to answer (`form` items). */
  readonly raterId: Id | null;
  readonly relation: Relation | null;
  /** Whom the review is about. */
  readonly reviewee: string;
  readonly self: boolean;
  readonly cycleName: string;
  readonly due: string;
  readonly state: RaterState | ReviewState;
  readonly returnedReason: string | null;
}

const reviewSubject = {
  person: performanceReview.personId,
  relationship: performanceReview.relationshipId,
  legalEntity: performanceReview.legalEntityId,
  record: performanceReview.id,
};

/** The reviews the actor conducts, through the reporting-line and Involvement Rules. */
async function conductedRows(ctx: OperationContext, actorPersonId: Id): Promise<ReviewRow[]> {
  if (!ctx.can(PERFORMANCE_PARTICIPATE)) return [];
  const rows = await readWithAccess(ctx, {
    capability: PERFORMANCE_PARTICIPATE,
    subjectKind: reviewKind,
    subject: reviewSubject,
    tables: [performanceReview],
    fields: { row: ['performance', 'employment'] },
    query: async ({ where, select }) => {
      const found = await ctx.tx.select({ row: performanceReview, ...select }).from(performanceReview)
        .where(and(eq(performanceReview.organizationId, ctx.organization.id), eq(performanceReview.reviewingManagerPersonId, actorPersonId), where));
      return found.map(entry => ({ id: entry.row.id, row: entry.row, accessRules: entry.accessRules, accessPersonId: entry.accessPersonId }));
    },
  });
  return rows.flatMap(entry => (entry.row ? [entry.row] : []));
}

async function cyclesById(ctx: OperationContext, ids: readonly Id[]) {
  if (ids.length === 0) return new Map<Id, typeof performanceCycle.$inferSelect>();
  const rows = await ctx.tx.select().from(performanceCycle)
    .where(and(eq(performanceCycle.organizationId, ctx.organization.id), inArray(performanceCycle.id, [...new Set(ids)])));
  return new Map(rows.map(row => [row.id, row]));
}

/** The actor's work: forms to write, Conclusions to write, results to release, by due date. */
export const myWork = defineQuery('performance.myWork', async (ctx, _input: Record<string, never>): Promise<WorkItem[]> => {
  requirePermission(ctx, PERFORMANCE_PARTICIPATE);
  const personId = await linkedPersonOf(ctx);
  if (personId === null) return [];
  const raters = await ctx.tx.select({ rater: performanceReviewRater, review: performanceReview }).from(performanceReviewRater)
    .innerJoin(performanceReview, and(eq(performanceReview.organizationId, performanceReviewRater.organizationId), eq(performanceReview.id, performanceReviewRater.reviewId)))
    .where(and(
      eq(performanceReviewRater.organizationId, ctx.organization.id),
      eq(performanceReviewRater.personId, personId),
      inArray(performanceReviewRater.state, ['invited', 'in_progress']),
      eq(performanceReview.state, 'collecting'),
    ));
  const conducted = (await conductedRows(ctx, personId)).filter(row => (row.state === 'concluding' && row.conclusionState !== 'awaiting_approval') || row.state === 'ready');
  const cycleMap = await cyclesById(ctx, [...raters.map(entry => entry.review.cycleId), ...conducted.map(row => row.cycleId)]);
  const names = await people(ctx).displayNames(ctx, { personIds: [...new Set([...raters.map(entry => entry.review.personId), ...conducted.map(row => row.personId)])], purpose: 'everyday' });
  const items: WorkItem[] = [];
  for (const { rater, review: row } of raters) {
    const found = cycleMap.get(row.cycleId);
    if (!found) continue;
    const cycleRow = reviewCycle(found, row);
    items.push({
      kind: 'form',
      reviewId: row.id,
      raterId: rater.id,
      relation: rater.relation,
      reviewee: names.get(row.personId) ?? '',
      self: rater.relation === 'self',
      cycleName: cycleRow.name,
      due: cycleRow.schedule.answeringDue,
      state: rater.state,
      returnedReason: rater.returnedReason ?? null,
    });
  }
  for (const row of conducted) {
    const found = cycleMap.get(row.cycleId);
    if (!found) continue;
    const cycleRow = reviewCycle(found, row);
    if (row.state === 'ready' && (await findTemplateVersion(ctx, cycleRow.templateVersionId)).definition.releaseMode !== 'manager_within_window') continue;
    items.push({
      kind: row.state === 'ready' ? 'release' : 'conclusion',
      reviewId: row.id,
      raterId: null,
      relation: null,
      reviewee: names.get(row.personId) ?? '',
      self: false,
      cycleName: cycleRow.name,
      due: row.state === 'ready' ? cycleRow.schedule.releaseUntil : cycleRow.schedule.conclusionDue,
      state: row.state,
      returnedReason: null,
    });
  }
  return items.sort((a, b) => (a.due < b.due ? -1 : a.due > b.due ? 1 : a.reviewee.localeCompare(b.reviewee)));
});

export interface MyReviewRow {
  readonly id: Id;
  readonly cycleName: string;
  readonly period: { readonly from: LocalDate; readonly to: LocalDate };
  readonly state: ReviewState;
  readonly finalRating: LabelView | null;
  readonly releasedAt: Instant | null;
  readonly acknowledgement: Acknowledgement | null;
  readonly selfRaterId: Id | null;
  readonly selfState: RaterState | null;
}

/** The actor's own reviews, newest first, through the self rule. */
export const myReviews = defineQuery('performance.myReviews', async (ctx, _input: Record<string, never>): Promise<MyReviewRow[]> => {
  requirePermission(ctx, PERFORMANCE_PARTICIPATE);
  const personId = await linkedPersonOf(ctx);
  if (personId === null) return [];
  const rows = await readWithAccess(ctx, {
    capability: PERFORMANCE_PARTICIPATE,
    subjectKind: reviewKind,
    subject: reviewSubject,
    tables: [performanceReview],
    fields: { row: ['performance'] },
    query: async ({ where, select }) => {
      const found = await ctx.tx.select({ row: performanceReview, ...select }).from(performanceReview)
        .where(and(eq(performanceReview.organizationId, ctx.organization.id), eq(performanceReview.personId, personId), where))
        .orderBy(desc(performanceReview.createdAt));
      return found.map(entry => ({ id: entry.row.id, row: entry.row, accessRules: entry.accessRules, accessPersonId: entry.accessPersonId }));
    },
  });
  const own = rows.flatMap(entry => (entry.row ? [entry.row] : []));
  const cycleMap = await cyclesById(ctx, own.map(row => row.cycleId));
  const items: MyReviewRow[] = [];
  for (const row of own) {
    const cycleRow = cycleMap.get(row.cycleId);
    if (!cycleRow || row.state === 'cancelled') continue;
    const context = await reviewContext(ctx, row);
    const result = row.state === 'released' ? await latestResult(ctx, row) : null;
    const self = raterOf(context, 'self');
    items.push({
      id: row.id,
      cycleName: cycleRow.name,
      period: { from: cycleRow.periodFrom, to: cycleRow.periodTo },
      state: row.state,
      finalRating: result ? labelOf(context.scale?.labels, result.finalCode) : null,
      releasedAt: row.releasedAt ?? null,
      acknowledgement: acknowledgementOn(row, today(ctx.clock, cycleRow.timeZone), (row.schedule ?? cycleRow.schedule).acknowledgementDays),
      selfRaterId: self?.id ?? null,
      selfState: self?.state ?? null,
    });
  }
  return items;
});

export interface TeamReviewRow {
  readonly id: Id;
  readonly reviewee: string;
  readonly cycleName: string;
  readonly state: ReviewState;
  readonly selfState: RaterState | null;
  readonly managerState: RaterState | null;
  readonly managerRaterId: Id | null;
  readonly conclusionState: ConclusionState;
  readonly flags: readonly ReviewFlag[];
  readonly due: string;
}

/** The reviews the actor conducts, by cycle and name, also for people who no longer report to them. */
export const teamReviews = defineQuery('performance.teamReviews', async (ctx, _input: Record<string, never>): Promise<TeamReviewRow[]> => {
  requirePermission(ctx, PERFORMANCE_PARTICIPATE);
  const personId = await linkedPersonOf(ctx);
  if (personId === null) return [];
  const rows = (await conductedRows(ctx, personId)).filter(row => row.state !== 'cancelled');
  const cycleMap = await cyclesById(ctx, rows.map(row => row.cycleId));
  const ids = rows.map(row => row.id);
  const raters = ids.length === 0
    ? []
    : await ctx.tx.select().from(performanceReviewRater)
        .where(and(eq(performanceReviewRater.organizationId, ctx.organization.id), inArray(performanceReviewRater.reviewId, ids)))
        .orderBy(asc(performanceReviewRater.relation));
  const names = await people(ctx).displayNames(ctx, { personIds: [...new Set(rows.map(row => row.personId))], purpose: 'sort' });
  return rows.flatMap((row) => {
    const found = cycleMap.get(row.cycleId);
    if (!found) return [];
    const cycleRow = reviewCycle(found, row);
    const self = raters.find(rater => rater.reviewId === row.id && rater.relation === 'self');
    const manager = raters.find(rater => rater.reviewId === row.id && rater.relation === 'manager');
    const due = row.state === 'collecting' ? cycleRow.schedule.answeringDue : row.state === 'concluding' ? cycleRow.schedule.conclusionDue : cycleRow.schedule.releaseUntil;
    return [{
      id: row.id,
      reviewee: names.get(row.personId) ?? '',
      cycleName: cycleRow.name,
      state: row.state,
      selfState: self?.state ?? null,
      managerState: manager?.state ?? null,
      managerRaterId: manager?.id ?? null,
      conclusionState: row.conclusionState,
      flags: row.flags,
      due,
    }];
  }).sort((a, b) => a.cycleName.localeCompare(b.cycleName) || a.reviewee.localeCompare(b.reviewee));
});

export interface HistoryEntry {
  readonly reviewId: Id;
  readonly cycleName: string;
  readonly period: { readonly from: LocalDate; readonly to: LocalDate };
  readonly template: { readonly name: LocalizedText; readonly number: number };
  readonly finalRating: LabelView | null;
  readonly ratingScale: { readonly id: Id; readonly family: string; readonly number: number } | null;
  readonly sections: readonly { readonly title: LocalizedText; readonly label: LabelView | null }[];
  readonly summary: string;
  readonly releasedAt: Instant;
  readonly resultVersion: number;
  readonly acknowledgement: Acknowledgement | null;
}

/**
 * The released reviews of a Person the viewer may see: the person themself, their current line
 * manager (the Result Summary of the relationship that reports to them today) and HR by Grant;
 * newest first.
 */
export const history = defineQuery('performance.history', async (ctx, input: { personId: Id; relationshipId?: never } | { relationshipId: Id; personId?: never }): Promise<HistoryEntry[]> => {
  if (!ctx.can(PERFORMANCE_PARTICIPATE) && !ctx.can(PERFORMANCE_VIEW)) requirePermission(ctx, PERFORMANCE_PARTICIPATE);
  const released = await ctx.tx.select({ id: performanceReview.id }).from(performanceReview)
    .where(and(eq(performanceReview.organizationId, ctx.organization.id), input.personId ? eq(performanceReview.personId, input.personId) : eq(performanceReview.relationshipId, input.relationshipId!), eq(performanceReview.state, 'released')));
  const entries: HistoryEntry[] = [];
  for (const { id } of released) {
    let reached;
    try {
      reached = await readReview(ctx, id);
    }
    catch (error) {
      if (error instanceof HuvelaError && error.code === 'not_found') continue;
      throw error;
    }
    if (reached.role === 'upper_manager') continue;
    const row = reached.row;
    const result = await latestResult(ctx, row);
    if (!result) continue;
    const cycleRow = reviewCycle(await findCycle(ctx, row.cycleId), row);
    const version = await findTemplateVersion(ctx, cycleRow.templateVersionId);
    const context = await reviewContext(ctx, row);
    const labels = context.scale?.labels;
    entries.push({
      reviewId: row.id,
      cycleName: cycleRow.name,
      period: { from: cycleRow.periodFrom, to: cycleRow.periodTo },
      template: { name: version.name, number: version.number },
      finalRating: labelOf(labels, result.finalCode),
      ratingScale: context.scale ? { id: context.scale.id, family: context.scale.family, number: context.scale.number } : null,
      sections: result.content.sections.map(entry => ({ title: entry.title, label: entry.label })),
      summary: result.content.conclusion.summary,
      releasedAt: result.releasedAt,
      resultVersion: result.number,
      acknowledgement: reached.role === 'line_manager' ? null : acknowledgementOn(row, today(ctx.clock, cycleRow.timeZone), (row.schedule ?? cycleRow.schedule).acknowledgementDays),
    });
  }
  return entries.sort((a, b) => (a.releasedAt < b.releasedAt ? 1 : -1));
});

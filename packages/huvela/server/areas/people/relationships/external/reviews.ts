/**
 * The Classification Review (ADR 0014 item 4): a confidential, human assessment of whether a
 * contractor or an external worker shows signs of disguised employment.
 *
 * - Readable and written only under `huvela.classification_review.manage`, through the access
 *   module with the relationship as subject. No self or reporting-line rule is registered for that
 *   Permission, so only an HR Grant reaches a review: never the person, never a manager. The
 *   relationship's Contract Coordinator is refused explicitly, even holding such a Grant.
 * - A review is opened, answered (any number of times while open) and concluded by the reviewer,
 *   who writes the conclusion and chooses the outcome. Nothing is concluded automatically: the
 *   count of indicators answered `yes` is shown, never turned into an outcome. A concluded review
 *   is never changed (the database refuses it); the next one is a new review.
 * - Concluding schedules `people.classificationReviewDue` on the next review date.
 */
import { and, desc, eq } from 'drizzle-orm';
import type { PermissionCode } from '@imans/app-kit';
import { authorize, linkedPersonOf, readWithAccess } from '../../../../kernel/access';
import { recordAuditEvent } from '../../../../kernel/audit';
import { HuvelaError } from '../../../../kernel/errors';
import { type CommandContext, type OperationContext, defineCommand, defineQuery } from '../../../../kernel/http';
import { type Id, newId } from '../../../../kernel/ids';
import { getLegalEntity } from '../../../../kernel/structure';
import { type Instant, LocalDate } from '../../../../kernel/time';
import { relationshipPopulation } from '../core/access';
import type { RelationshipKind } from '../core/domain/traits';
import { relationshipKind, relationshipToday } from '../core/kinds';
import { type RelationshipRow, findRelationship } from '../core/rows';
import { peopleRelationship } from '../core/schema';
import { viewerCoordinates } from './coordinator';
import {
  type Answer, CLASSIFICATION_QUESTIONS, type ClassificationAnswers, type ClassificationQuestion, QUESTION_SET_VERSION, REVIEW_OUTCOMES, type ReviewOutcome, type ReviewState,
  cleanAnswers, indicatorsPresent, nextReviewOn, reviewDue, unanswered,
} from './domain/classification';
import { isNonEmployeeKind } from './domain/guardrails';
import { notFound, refuse } from './errors';
import { classificationReviewKind } from './kinds';
import { type ReviewRow, findReview, latestReview, updateReview } from './review-rows';
import { peopleClassificationReview } from './schema';
import { watchReview } from './work';

/** The Permission of the Classification Review. */
export const CLASSIFICATION_REVIEW_PERMISSION: PermissionCode = 'huvela.classification_review.manage';

const subjectColumns = {
  person: peopleClassificationReview.personId,
  relationship: peopleClassificationReview.relationshipId,
  legalEntity: peopleClassificationReview.legalEntityId,
};

/** Every column of a review, for the access module's projection. */
const REVIEW_COLUMNS = {
  id: peopleClassificationReview.id,
  organizationId: peopleClassificationReview.organizationId,
  createdAt: peopleClassificationReview.createdAt,
  relationshipId: peopleClassificationReview.relationshipId,
  personId: peopleClassificationReview.personId,
  legalEntityId: peopleClassificationReview.legalEntityId,
  state: peopleClassificationReview.state,
  questionSet: peopleClassificationReview.questionSet,
  answers: peopleClassificationReview.answers,
  reviewerUserId: peopleClassificationReview.reviewerUserId,
  reviewerName: peopleClassificationReview.reviewerName,
  conclusion: peopleClassificationReview.conclusion,
  outcome: peopleClassificationReview.outcome,
  reviewedOn: peopleClassificationReview.reviewedOn,
  nextReviewOn: peopleClassificationReview.nextReviewOn,
  concludedAt: peopleClassificationReview.concludedAt,
  version: peopleClassificationReview.version,
};

export interface ClassificationReviewView {
  readonly id: Id;
  readonly relationshipId: Id;
  readonly state: ReviewState;
  readonly questionSet: string;
  readonly answers: ClassificationAnswers;
  readonly reviewerName: string;
  readonly conclusion: string | null;
  readonly outcome: ReviewOutcome | null;
  readonly reviewedOn: LocalDate | null;
  readonly nextReviewOn: LocalDate | null;
  readonly concludedAt: Instant | null;
  /** How many answers are `yes`: shown to the reviewer, never a conclusion. */
  readonly indicators: number;
  /** The questions without an answer yet. */
  readonly unanswered: readonly string[];
  readonly version: number;
}

const viewOf = (row: ReviewRow): ClassificationReviewView => ({
  id: row.id,
  relationshipId: row.relationshipId,
  state: row.state,
  questionSet: row.questionSet,
  answers: row.answers,
  reviewerName: row.reviewerName,
  conclusion: row.conclusion,
  outcome: row.outcome,
  reviewedOn: row.reviewedOn,
  nextReviewOn: row.nextReviewOn,
  concludedAt: row.concludedAt,
  indicators: indicatorsPresent(row.answers),
  unanswered: unanswered(row.answers),
  version: row.version,
});

/** The Classification Reviews of a relationship, as the panel reads them. */
export interface ClassificationReviewsView {
  readonly relationshipId: Id;
  readonly kind: RelationshipKind;
  /** The question set in use: a documented default awaiting specialist validation. */
  readonly questionSet: string;
  readonly questions: readonly ClassificationQuestion[];
  readonly outcomes: readonly ReviewOutcome[];
  /** Most recent first. */
  readonly reviews: readonly ClassificationReviewView[];
  /** Whether a review is due now (none yet, one open, or the next review date is near). */
  readonly due: boolean;
}

/** `not_found` unless the relationship is inside the viewer's population under the review's Permission: its existence is not revealed. */
async function requireReached(ctx: OperationContext, relationshipId: Id): Promise<void> {
  const reached = await relationshipPopulation(ctx, CLASSIFICATION_REVIEW_PERMISSION);
  const [row] = await ctx.tx.select({ id: peopleRelationship.id }).from(peopleRelationship)
    .where(and(eq(peopleRelationship.organizationId, ctx.organization.id), eq(peopleRelationship.id, relationshipId), reached))
    .limit(1);
  if (!row) throw notFound('employment_relationship');
}

/**
 * A refusal for the relationship's own Contract Coordinator, whatever Grant they hold, and for the
 * Person the review is about.
 */
async function refuseExcluded(ctx: OperationContext, relationship: Pick<RelationshipRow, 'id' | 'personId'>): Promise<void> {
  if ((await linkedPersonOf(ctx)) === relationship.personId) {
    throw new HuvelaError('no_access', { i18nKey: 'huvela.people.relationships_external.errors.review_about_self', details: { rule: 'people.review_about_self' }, message: 'people: a Classification Review is never read by its Person' });
  }
  if (await viewerCoordinates(ctx, relationship.id)) {
    throw new HuvelaError('no_access', { i18nKey: 'huvela.people.relationships_external.errors.coordinator_no_review', details: { rule: 'people.coordinator_no_review' }, message: 'people: a Contract Coordinator never reads a Classification Review' });
  }
}

/** The relationship a review is about: a confirmed contractor or external worker. */
async function reviewedRelationship(ctx: OperationContext, relationshipId: Id, options: { lock?: boolean } = {}): Promise<RelationshipRow> {
  const row = await findRelationship(ctx, relationshipId, options);
  if (!isNonEmployeeKind(row.kind)) throw refuse('domain_rule_violated', 'review_only_non_employee', null, { kind: row.kind });
  if (row.recordState === 'cancelled') throw refuse('domain_rule_violated', 'review_relationship_cancelled');
  return row;
}

async function authorizeReview(ctx: OperationContext, row: RelationshipRow): Promise<void> {
  await refuseExcluded(ctx, row);
  await authorize(ctx, {
    capability: CLASSIFICATION_REVIEW_PERMISSION,
    subject: { personId: row.personId, relationshipId: row.id, legalEntityId: row.legalEntityId },
    classes: ['employment'],
  });
}

const reviewerOf = (ctx: OperationContext): { userId: string; name: string } => (ctx.actor.kind === 'user'
  ? { userId: ctx.actor.userId, name: ctx.actor.name }
  : { userId: ctx.actor.actsAsUserId ?? `machine:${ctx.actor.principalId}`, name: ctx.actor.label });

function answersOf(raw: Readonly<Record<string, { answer?: unknown; note?: unknown } | undefined>> | undefined): Record<string, { answer: Answer; note: string | null }> {
  const { answers, refused } = cleanAnswers(raw ?? {});
  if (refused.length > 0) throw refuse('invalid_input', 'review_answer', ['answers', refused[0]!], { question: refused[0]! });
  return answers;
}

/**
 * The Classification Reviews of a non-employee relationship, most recent first, with the question
 * set and whether one is due. Under `huvela.classification_review.manage` only; refused to the
 * relationship's Contract Coordinator; a relationship outside the viewer's population under that
 * Permission is `not_found`.
 */
export const classificationReviewsOf = defineQuery('people.classificationReviewsOf', async (ctx, input: { relationshipId: Id }): Promise<ClassificationReviewsView> => {
  if (!ctx.can(CLASSIFICATION_REVIEW_PERMISSION)) throw new HuvelaError('no_permission', { params: { permission: CLASSIFICATION_REVIEW_PERMISSION } });
  await requireReached(ctx, input.relationshipId);
  const relationship = await reviewedRelationship(ctx, input.relationshipId);
  await refuseExcluded(ctx, relationship);
  const rows = await readWithAccess<ReviewRow>(ctx, {
    capability: CLASSIFICATION_REVIEW_PERMISSION,
    subjectKind: classificationReviewKind,
    subject: subjectColumns,
    tables: peopleClassificationReview,
    describe: { personId: relationship.personId },
    query: ({ where, select }) => ctx.tx.select({ ...REVIEW_COLUMNS, ...select }).from(peopleClassificationReview)
      .where(and(eq(peopleClassificationReview.organizationId, ctx.organization.id), eq(peopleClassificationReview.relationshipId, relationship.id), where))
      .orderBy(desc(peopleClassificationReview.createdAt), desc(peopleClassificationReview.id)) as unknown as Promise<ReviewRow[]>,
  });
  // The projection keeps every field of an `employment` Grant; a row the Grant does not cover in full is left out.
  const reviews = rows.filter(row => row.accessHidden.length === 0).map(row => viewOf(row as unknown as ReviewRow));
  const latest = reviews[0] ?? null;
  return {
    relationshipId: relationship.id,
    kind: relationship.kind,
    questionSet: QUESTION_SET_VERSION,
    questions: CLASSIFICATION_QUESTIONS,
    outcomes: REVIEW_OUTCOMES,
    reviews,
    due: reviewDue(latest ? { state: latest.state, nextReviewOn: latest.nextReviewOn } : null, relationshipToday(ctx)),
  };
});

export interface OpenClassificationReviewInput {
  /** A chosen id (the demo derives it from a story key); a new one otherwise. */
  readonly id?: Id | null;
  readonly relationshipId: Id;
  /** Answers already known, by question code. */
  readonly answers?: Readonly<Record<string, { answer?: unknown; note?: unknown } | undefined>>;
}

/**
 * Opens a Classification Review of a contractor or an external worker, with the answers known so
 * far. One open review per relationship at a time.
 */
export const openClassificationReview = defineCommand('people.openClassificationReview', async (ctx, input: OpenClassificationReviewInput): Promise<ClassificationReviewView> => {
  const relationship = await reviewedRelationship(ctx, input.relationshipId, { lock: true });
  await authorizeReview(ctx, relationship);
  return insertReview(ctx, relationship, input);
});

/** Opens a review whose creation the caller authorized (the command above, the demo). */
export async function insertReview(ctx: CommandContext, relationship: RelationshipRow, input: OpenClassificationReviewInput): Promise<ClassificationReviewView> {
  const latest = await latestReview(ctx, relationship.id);
  if (latest?.state === 'open') throw refuse('domain_rule_violated', 'review_already_open', null, { reviewId: latest.id });
  const answers = answersOf(input.answers);
  const reviewer = reviewerOf(ctx);
  const id = input.id ?? newId();
  const [row] = await ctx.tx.insert(peopleClassificationReview).values({
    id,
    organizationId: ctx.organization.id,
    relationshipId: relationship.id,
    personId: relationship.personId,
    legalEntityId: relationship.legalEntityId,
    state: 'open',
    questionSet: QUESTION_SET_VERSION,
    answers,
    reviewerUserId: reviewer.userId,
    reviewerName: reviewer.name,
  }).returning();
  await recordAuditEvent(ctx, {
    action: 'people.classification_review.opened',
    subject: { kind: relationshipKind, id: relationship.id, personId: relationship.personId, legalEntityId: relationship.legalEntityId, employmentRelationshipId: relationship.id },
    changes: [{ table: peopleClassificationReview, id, fields: [peopleClassificationReview.state, peopleClassificationReview.answers] }],
  });
  return viewOf(row!);
}

export interface RecordClassificationReviewInput {
  readonly reviewId: Id;
  /** The answers as they stand now (replacing the earlier ones), by question code. */
  readonly answers: Readonly<Record<string, { answer?: unknown; note?: unknown } | undefined>>;
  /** Concludes the review: every question answered, a conclusion and an outcome required. */
  readonly conclude?: boolean;
  readonly conclusion?: string | null;
  readonly outcome?: ReviewOutcome | null;
  /** Default: a year after the review. */
  readonly nextReviewOn?: LocalDate | null;
}

/**
 * Records the answers of an open review and, with `conclude`, the reviewer's conclusion, outcome
 * and next review date, after which the review never changes. The reviewer is the user recording
 * it. Send the review's version.
 */
export const recordClassificationReview = defineCommand('people.recordClassificationReview', async (ctx, input: RecordClassificationReviewInput): Promise<ClassificationReviewView> => {
  const review = await findReview(ctx, input.reviewId, { lock: true });
  const relationship = await reviewedRelationship(ctx, review.relationshipId);
  await authorizeReview(ctx, relationship);
  ctx.expectVersion(review.version);
  return saveReview(ctx, review, relationship, input);
});

/** Records answers or a conclusion the caller authorized (the command above, the demo). */
export async function saveReview(ctx: CommandContext, review: ReviewRow, relationship: RelationshipRow, input: Omit<RecordClassificationReviewInput, 'reviewId'>): Promise<ClassificationReviewView> {
  if (review.state !== 'open') throw refuse('domain_rule_violated', 'review_concluded');
  const answers = answersOf(input.answers);
  const reviewer = reviewerOf(ctx);
  if (!input.conclude) {
    const saved = await updateReview(ctx, review, { answers, reviewerUserId: reviewer.userId, reviewerName: reviewer.name });
    await recordAuditEvent(ctx, {
      action: 'people.classification_review.answered',
      subject: { kind: relationshipKind, id: relationship.id, personId: relationship.personId, legalEntityId: relationship.legalEntityId, employmentRelationshipId: relationship.id },
      changes: [{ table: peopleClassificationReview, id: review.id, fields: [peopleClassificationReview.answers] }],
    });
    return viewOf(saved);
  }
  const missing = unanswered(answers);
  if (missing.length > 0) throw refuse('domain_rule_violated', 'review_unanswered', ['answers', missing[0]!], { count: missing.length });
  const conclusion = input.conclusion?.trim().slice(0, 4000) || null;
  if (conclusion === null) throw refuse('invalid_input', 'review_conclusion_required', ['conclusion']);
  const outcome = input.outcome ?? null;
  if (outcome === null || !(REVIEW_OUTCOMES as readonly string[]).includes(outcome)) throw refuse('invalid_input', 'review_outcome_required', ['outcome']);
  const reviewedOn = relationshipToday(ctx);
  const next = nextReviewOn(reviewedOn, input.nextReviewOn ? LocalDate.parse(input.nextReviewOn) : null);
  if (next === 'before_review') throw refuse('invalid_input', 'next_review_before_review', ['nextReviewOn']);
  const concluded = await updateReview(ctx, review, {
    answers,
    state: 'concluded',
    conclusion,
    outcome,
    reviewedOn,
    nextReviewOn: next,
    concludedAt: ctx.clock.now(),
    reviewerUserId: reviewer.userId,
    reviewerName: reviewer.name,
  });
  await recordAuditEvent(ctx, {
    action: 'people.classification_review.concluded',
    subject: { kind: relationshipKind, id: relationship.id, personId: relationship.personId, legalEntityId: relationship.legalEntityId, employmentRelationshipId: relationship.id },
    changes: [{
      table: peopleClassificationReview,
      id: review.id,
      fields: [
        { column: peopleClassificationReview.state, from: 'open', to: 'concluded' },
        peopleClassificationReview.answers, peopleClassificationReview.conclusion, peopleClassificationReview.outcome, peopleClassificationReview.nextReviewOn,
      ],
    }],
  });
  const entity = await getLegalEntity(ctx, { id: relationship.legalEntityId });
  await watchReview(ctx, { relationshipId: relationship.id, due: next, timeZone: entity.timeZone });
  return viewOf(concluded);
}

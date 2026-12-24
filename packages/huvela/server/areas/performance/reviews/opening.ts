/**
 * Opening one review at launch: the review row with its pins, the forms of its Relations on the
 * questionnaire engine, and its raters. Internal to the area: the `cycles` group calls it from
 * `launchCycle`, inside that command.
 *
 * - One form per Relation and form shape in a cycle (`performance_review_form`), published under
 *   `performance.form_<hash>` and stored in one identified Collection of class `performance`; each
 *   rater is an Admission about the review, so one manager answers several reviews in one
 *   Collection and the engine keeps each apart.
 * - The self rater is the reviewee; without a user account they are `not_available` (`no_access`)
 *   and drop out of the weights. The manager rater is the pinned Reviewing Manager; with none the
 *   review is flagged `no_reviewing_manager` and waits for HR.
 * - A programme's review is enrolled `pending` by the `cycles` group and opened on its day with
 *   `openPendingReview`: its pins are written then, and its forms and raters opened the same way.
 */
import { and, eq, isNull } from 'drizzle-orm';
import { linkedUserOf } from '../../../kernel/access';
import { recordAuditEvent } from '../../../kernel/audit';
import type { CommandContext } from '../../../kernel/http';
import { type Id, newId } from '../../../kernel/ids';
import { admitRespondent, openCollection, publishQuestionnaire, withdrawAdmission } from '../../../kernel/questionnaire';
import { performanceReview } from '../cycles/schema';
import type { ReviewFlag } from '../cycles/schema';
import { type LocalizedText, cycleKind, refuse, reviewKind } from '../templates/common';
import { type FormCompetency, type Relation, type TemplateDefinition, isAnonymousRelation } from '../templates/domain/definition';
import { buildForm } from '../templates/form';
import { performanceReviewForm, performanceReviewRater } from './schema';
import { initializeRaters } from './raters';
import { captureGoals, storeGoalSnapshot } from './goal-snapshot';
import type { GoalSnapshot } from '../templates/domain/goals';

export interface OpenReviewInput {
  readonly cycleId: Id;
  readonly definition: TemplateDefinition;
  readonly templateName: LocalizedText;
  readonly relationshipId: Id;
  readonly personId: Id;
  readonly legalEntityId: Id;
  readonly jobId: Id | null;
  readonly unitId: Id | null;
  readonly establishmentId: Id | null;
  readonly manager: { readonly relationshipId: Id; readonly personId: Id } | null;
  readonly profile: readonly FormCompetency[];
  readonly matched: readonly string[];
  readonly id?: Id;
}

/** The form of a Relation in a cycle for this shape: an existing one, or a new one with its Collection. */
async function formFor(ctx: CommandContext, cycleId: Id, relation: Relation, built: NonNullable<ReturnType<typeof buildForm>>) {
  const [existing] = await ctx.tx.select().from(performanceReviewForm)
    .where(and(
      eq(performanceReviewForm.organizationId, ctx.organization.id),
      eq(performanceReviewForm.cycleId, cycleId),
      eq(performanceReviewForm.relation, relation),
      eq(performanceReviewForm.formHash, built.hash),
      isNull(performanceReviewForm.reviewId),
    ));
  if (existing) return existing;
  const published = await publishQuestionnaire(ctx, { definition: { key: built.questionnaire.key, title: built.questionnaire.title, items: built.questionnaire.items } });
  const collection = await openCollection(ctx, { versionId: published.versionId, identityMode: 'identified', dataClass: 'performance' });
  const [row] = await ctx.tx.insert(performanceReviewForm).values({
    organizationId: ctx.organization.id,
    cycleId,
    relation,
    formHash: built.hash,
    questionnaireVersionId: published.versionId,
    collectionId: collection.id,
    form: built.form,
  }).returning();
  await auditForm(ctx, row!.id, { kind: cycleKind, id: cycleId });
  return row!;
}

function auditForm(ctx: CommandContext, id: Id, subject: { kind: typeof cycleKind | typeof reviewKind; id: Id }) {
  const table = performanceReviewForm;
  return recordAuditEvent(ctx, { action: 'performance.review_form.created', subject,
    changes: [{ table, id, fields: [table.relation, table.questionnaireVersionId, table.collectionId, table.form] }] });
}

/** Creates a review in `collecting` with its forms and raters; returns its id. */
export async function openReview(ctx: CommandContext, input: OpenReviewInput): Promise<Id> {
  const reviewId = input.id ?? newId();
  const now = ctx.clock.now();
  const flags: ReviewFlag[] = input.manager === null ? ['no_reviewing_manager'] : [];
  const [review] = await ctx.tx.insert(performanceReview).values({
    id: reviewId,
    organizationId: ctx.organization.id,
    cycleId: input.cycleId,
    relationshipId: input.relationshipId,
    personId: input.personId,
    legalEntityId: input.legalEntityId,
    jobId: input.jobId,
    unitId: input.unitId,
    establishmentId: input.establishmentId,
    reviewingManagerRelationshipId: input.manager?.relationshipId ?? null,
    reviewingManagerPersonId: input.manager?.personId ?? null,
    profile: input.profile,
    eligibility: input.matched,
    state: 'collecting',
    flags,
    updatedAt: now,
  }).returning();
  const goals = await captureGoals(ctx, input);
  if (goals) await storeGoalSnapshot(ctx, review!, goals);
  await openForms(ctx, reviewId, input, goals);
  return reviewId;
}

export type OpenPendingReviewInput = Omit<OpenReviewInput, 'relationshipId' | 'legalEntityId' | 'matched' | 'id'> & {
  readonly reviewId: Id;
  /** The review's version as read, so the update cannot pass a concurrent one. */
  readonly version: number;
  /** Flags the review already carries, kept. */
  readonly flags: readonly ReviewFlag[];
};

/** Opens a `pending` review of a programme: writes its pins, moves it to `collecting` and opens its forms and raters. */
export async function openPendingReview(ctx: CommandContext, input: OpenPendingReviewInput): Promise<void> {
  const flags: ReviewFlag[] = [...input.flags.filter(flag => flag !== 'no_reviewing_manager'), ...(input.manager === null ? ['no_reviewing_manager' as const] : [])];
  const updated = await ctx.tx.update(performanceReview).set({
    jobId: input.jobId,
    unitId: input.unitId,
    establishmentId: input.establishmentId,
    reviewingManagerRelationshipId: input.manager?.relationshipId ?? null,
    reviewingManagerPersonId: input.manager?.personId ?? null,
    profile: input.profile,
    state: 'collecting',
    flags,
    updatedAt: ctx.clock.now(),
    version: input.version + 1,
  }).where(and(
    eq(performanceReview.organizationId, ctx.organization.id),
    eq(performanceReview.id, input.reviewId),
    eq(performanceReview.state, 'pending'),
    eq(performanceReview.version, input.version),
  )).returning();
  const [review] = updated;
  if (!review) return;
  const goals = await captureGoals(ctx, { ...input, relationshipId: review.relationshipId });
  if (goals) await storeGoalSnapshot(ctx, review, goals);
  await openForms(ctx, input.reviewId, input, goals);
}

type FormInput = Pick<OpenReviewInput, 'cycleId' | 'definition' | 'templateName' | 'personId' | 'manager' | 'profile'>;

/** Reuses rater ids on refresh; a started form is never discarded or mapped to new questions. */
export async function openIdentifiedForms(
  ctx: CommandContext,
  reviewId: Id,
  input: FormInput,
  goals: GoalSnapshot | null,
  refresh = false,
): Promise<void> {
  const existing = refresh
    ? await ctx.tx.select().from(performanceReviewRater).where(and(
        eq(performanceReviewRater.organizationId, ctx.organization.id), eq(performanceReviewRater.reviewId, reviewId),
      )).for('update')
    : [];
  const respondents: Partial<Record<Relation, { personId: Id } | null>> = {
    self: { personId: input.personId },
    manager: input.manager ? { personId: input.manager.personId } : null,
  };
  for (const relation of input.definition.relations) {
    const respondent = respondents[relation];
    if (!respondent || (relation === 'manager' && respondent.personId === respondents.self?.personId)) continue;
    const previous = existing.find(rater => rater.relation === relation);
    const built = buildForm({ definition: input.definition, relation, title: input.templateName, competencies: input.profile, goals });
    if (!built && !previous) continue;
    const form = built ? await formFor(ctx, input.cycleId, relation, built) : null;
    if (previous?.formId === (form?.id ?? null)) continue;
    if (previous && (previous.submittedCount > 0 || !['invited', 'not_available'].includes(previous.state))) {
      throw refuse('domain_rule_violated', 'goals_form_started');
    }
    if (previous?.admissionId) await withdrawAdmission(ctx, { admissionId: previous.admissionId, reason: 'The review goal snapshot was refreshed' });
    const userId = await linkedUserOf(ctx, respondent.personId);
    const admission = form && userId
      ? await admitRespondent(ctx, {
          collectionId: form.collectionId,
          respondent: { personId: respondent.personId, userId },
          about: { kind: reviewKind, id: reviewId },
        })
      : null;
    const fields = {
      formId: form?.id ?? null,
      state: admission ? 'invited' as const : 'not_available' as const,
      unavailableReason: !userId ? 'no_access' : null,
      admissionId: admission?.id ?? null,
    };
    const table = performanceReviewRater;
    const [rater] = previous
      ? await ctx.tx.update(table).set({ ...fields, version: previous.version + 1 }).where(eq(table.id, previous.id)).returning({ id: table.id })
      : await ctx.tx.insert(table).values({ ...fields, organizationId: ctx.organization.id, reviewId, personId: respondent.personId, relation }).returning({ id: table.id });
    await recordAuditEvent(ctx, { action: 'performance.review_rater.assigned', subject: { kind: reviewKind, id: reviewId },
      changes: [{ table, id: rater!.id, fields: [table.formId, table.state, table.admissionId] }] });
  }
}

async function openForms(ctx: CommandContext, reviewId: Id, input: FormInput, goals: GoalSnapshot | null): Promise<void> {
  await openIdentifiedForms(ctx, reviewId, input, goals);
  const anonymous = input.definition.relations.find(isAnonymousRelation);
  if (!anonymous) return;
  const built = buildForm({ definition: input.definition, relation: anonymous, title: input.templateName, competencies: input.profile });
  if (!built) return;
  const published = await publishQuestionnaire(ctx, { definition: built.questionnaire });
  const collection = await openCollection(ctx, {
    versionId: published.versionId, identityMode: 'anonymous', protocol: 'rater_group', dataClass: 'performance',
    dimensions: ['relation'], minGroupSize: input.definition.minGroupSize ?? 3,
  });
  const [form] = await ctx.tx.insert(performanceReviewForm).values({
    organizationId: ctx.organization.id, cycleId: input.cycleId, reviewId, relation: anonymous, formHash: built.hash,
    questionnaireVersionId: published.versionId, collectionId: collection.id, form: built.form,
  }).returning({ id: performanceReviewForm.id });
  await auditForm(ctx, form!.id, { kind: reviewKind, id: reviewId });
  await initializeRaters(ctx, reviewId, input.definition);
}

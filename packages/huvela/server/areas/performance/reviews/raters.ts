import { and, eq, inArray } from 'drizzle-orm';
import { linkedPersonOf, linkedUserOf } from '../../../kernel/access';
import { recordAuditEvent } from '../../../kernel/audit';
import { type CommandContext, type OperationContext, defineCommand, defineQuery } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import { people } from '../../../kernel/people-port';
import { admitRespondent, withdrawAdmission } from '../../../kernel/questionnaire';
import { LocalDate, today } from '../../../kernel/time';
import { findCycle, reviewCycle } from '../cycles/cycles';
import { performanceReview } from '../cycles/schema';
import { PERFORMANCE_PARTICIPATE, notFound, raterKind, refuse, requirePermission, reviewKind } from '../templates/common';
import { type TemplateDefinition, isAnonymousRelation } from '../templates/domain/definition';
import { findTemplateVersion } from '../templates/templates';
import { authorizeHr, authorizeReviewingManager, authorizeSelf, lockReview, readOwnAnonymousRater, readReview } from './access';
import { advanceInput, scheduleInput } from './work';
import { DECLINE_REASONS, performanceReviewForm, performanceReviewRater } from './schema';

import { performanceDefaultsOf } from '../settings-store';

type Review = typeof performanceReview.$inferSelect;
type Rater = typeof performanceReviewRater.$inferSelect;
type Nominee = { personId: Id; relation: 'peer' | 'other'; acceptWarnings?: boolean };
type Nomination = { reviewId: Id; nominees: readonly Nominee[] };
export const NOTICE_VERSION = 'performance.rater_notice.v1';

export async function anonymousFormOf(ctx: OperationContext, reviewId: Id) {
  const [row] = await ctx.tx.select().from(performanceReviewForm).where(and(
    eq(performanceReviewForm.organizationId, ctx.organization.id), eq(performanceReviewForm.reviewId, reviewId),
  ));
  return row ?? null;
}

async function invitation(ctx: CommandContext, row: Rater) {
  const userId = await linkedUserOf(ctx, row.personId);
  await ctx.tx.update(performanceReviewRater).set({
    state: userId ? 'invited' : 'not_available',
    unavailableReason: userId ? null : 'no_access', version: row.version + 1,
  }).where(eq(performanceReviewRater.id, row.id));
}

/** Create the engine Admission in the submission transaction, so generic questionnaires cannot bypass this form's notice or cutoff. */
export async function admitAnonymousRater(ctx: CommandContext, rater: Rater) {
  const form = await anonymousFormOf(ctx, rater.reviewId);
  if (!form) throw notFound('performance_rater');
  return admitRespondent(ctx, { collectionId: form.collectionId, respondent: { personId: rater.personId, userId: await linkedUserOf(ctx, rater.personId) }, group: { relation: rater.relation } });
}

async function stage(ctx: CommandContext, review: Review, definition: TemplateDefinition, source: 'manager' | 'hr' | 'cutoff') {
  const form = await anonymousFormOf(ctx, review.id);
  if (!form) throw notFound('performance_rater');
  const candidates = await ctx.tx.select().from(performanceReviewRater).where(and(
    eq(performanceReviewRater.reviewId, review.id), eq(performanceReviewRater.organizationId, ctx.organization.id),
    eq(performanceReviewRater.state, 'proposed'),
  ));
  for (const candidate of candidates) await invitation(ctx, candidate);
  const peers = candidates.filter(row => row.relation === 'peer').length;
  if (review.state === 'nominating') {
    await ctx.tx.update(performanceReview).set({ state: 'collecting', version: review.version + 1, updatedAt: ctx.clock.now(),
      flags: definition.relations.includes('peer') && peers < (definition.peerMinimum ?? 3)
        ? [...new Set([...review.flags, 'insufficient_nominees' as const])]
        : review.flags,
    }).where(eq(performanceReview.id, review.id));
  }
  await recordAuditEvent(ctx, { action: 'performance.raters.confirmed', subject: { kind: reviewKind, id: review.id, personId: review.personId }, reason: source });
}

export async function confirmAtCutoff(ctx: CommandContext, review: Review) {
  const cycle = reviewCycle(await findCycle(ctx, review.cycleId), review);
  const version = await findTemplateVersion(ctx, cycle.templateVersionId);
  await stage(ctx, review, version.definition, 'cutoff');
}

export async function initializeRaters(ctx: CommandContext, reviewId: Id, definition: TemplateDefinition) {
  const review = await lockReview(ctx, reviewId);
  const cycle = reviewCycle(await findCycle(ctx, review.cycleId), review);
  const form = await anonymousFormOf(ctx, reviewId);
  if (!form) return;
  if (definition.relations.includes('report')) {
    const on = review.opensOn ?? cycle.referenceDate;
    const direct = await people(ctx).reports(ctx, { managerRelationshipId: review.relationshipId, on, depth: 1 });
    const earlier = await people(ctx).reports(ctx, { managerRelationshipId: review.relationshipId, on: LocalDate.addDays(on, -(definition.reportTenureDays ?? 60)), depth: 1 });
    for (const relationshipId of direct) {
      if (!earlier.includes(relationshipId)) continue;
      const facts = await people(ctx).employment(ctx, { relationshipId });
      if (!facts || facts.personId === review.personId || facts.personId === review.reviewingManagerPersonId) continue;
      const [row] = await ctx.tx.insert(performanceReviewRater).values({ organizationId: ctx.organization.id, reviewId,
        personId: facts.personId, source: 'automatic', relation: 'report', formId: form.id, state: 'proposed',
      }).onConflictDoNothing().returning();
      if (row) await invitation(ctx, row);
    }
  }
  if (definition.relations.includes('peer') || definition.relations.includes('other')) {
    await ctx.tx.update(performanceReview).set({ state: 'nominating' }).where(eq(performanceReview.id, reviewId));
  }
  await scheduleInput(ctx, review, cycle);
}

async function addNominees(ctx: CommandContext, review: Review, definition: TemplateDefinition, nominees: readonly Nominee[], source: Rater['source']) {
  const form = await anonymousFormOf(ctx, review.id);
  if (!form) throw notFound('performance_rater');
  const existing = await ctx.tx.select().from(performanceReviewRater).where(eq(performanceReviewRater.reviewId, review.id));
  const on = today(ctx.clock, (await findCycle(ctx, review.cycleId)).timeZone);
  const reports = new Set(await people(ctx).reports(ctx, { managerRelationshipId: review.relationshipId, on, depth: 1 }));
  const { defaults: { raterLimit, crossEntityRaters } } = await performanceDefaultsOf(ctx);
  for (const nominee of nominees) {
    if (!['peer', 'other'].includes(nominee.relation) || !definition.relations.includes(nominee.relation)
      || nominee.personId === review.personId || nominee.personId === review.reviewingManagerPersonId || existing.some(row => row.personId === nominee.personId)) {
      throw refuse('invalid_input', 'invalid_nominee', ['nominees']);
    }
    const relationships = await people(ctx).relationshipsOf(ctx, { personId: nominee.personId, on });
    const userId = await linkedUserOf(ctx, nominee.personId);
    if (!userId || !relationships.length || relationships.some(row => reports.has(row.relationshipId))) throw refuse('invalid_input', 'invalid_nominee', ['nominees']);
    const max = nominee.relation === 'peer' ? definition.peerMaximum ?? 8 : definition.otherMaximum ?? 3;
    if (existing.filter(row => row.relation === nominee.relation && !['not_included', 'withdrawn', 'declined'].includes(row.state)).length >= max) {
      throw refuse('domain_rule_violated', 'nomination_limit');
    }
    const load = await ctx.tx.select({ id: performanceReviewRater.id }).from(performanceReviewRater)
      .innerJoin(performanceReview, eq(performanceReview.id, performanceReviewRater.reviewId))
      .where(and(eq(performanceReviewRater.organizationId, ctx.organization.id), eq(performanceReviewRater.personId, nominee.personId),
        inArray(performanceReview.state, ['nominating', 'collecting']), inArray(performanceReviewRater.state, ['proposed', 'invited', 'in_progress']))).limit(raterLimit);
    const crossEntity = !relationships.some(row => row.legalEntityId === review.legalEntityId);
    if (load.length >= raterLimit && (source === 'nominated_by_reviewee' || !nominee.acceptWarnings)) throw refuse('domain_rule_violated', 'rater_load_limit');
    if (crossEntity && (!crossEntityRaters || !nominee.acceptWarnings)) throw refuse('domain_rule_violated', 'rater_cross_entity');
    const [row] = await ctx.tx.insert(performanceReviewRater).values({ organizationId: ctx.organization.id, reviewId: review.id,
      formId: form.id, personId: nominee.personId, relation: nominee.relation, source, state: 'proposed',
    }).returning();
    if (row) existing.push(row);
  }
}

async function operator(ctx: CommandContext, review: Review) {
  if (await linkedPersonOf(ctx) === review.reviewingManagerPersonId && review.reviewingManagerPersonId !== null) {
    await authorizeReviewingManager(ctx, review);
    return 'manager' as const;
  }
  await authorizeHr(ctx, review);
  return 'hr' as const;
}

export const proposeRaters = defineCommand('performance.proposeRaters', async (ctx, input: Nomination) => {
  const review = await lockReview(ctx, input.reviewId);
  await authorizeSelf(ctx, review);
  ctx.expectVersion(review.version);
  if (review.state !== 'nominating') throw refuse('domain_rule_violated', 'nomination_closed');
  const cycle = reviewCycle(await findCycle(ctx, review.cycleId), review);
  const version = await findTemplateVersion(ctx, cycle.templateVersionId);
  await addNominees(ctx, review, version.definition, input.nominees, 'nominated_by_reviewee');
  await ctx.tx.update(performanceReview).set({ version: review.version + 1, updatedAt: ctx.clock.now() }).where(eq(performanceReview.id, review.id));
  await recordAuditEvent(ctx, { action: 'performance.raters.proposed', subject: { kind: reviewKind, id: review.id, personId: review.personId } });
  return { reviewId: review.id };
});

export const confirmRaters = defineCommand('performance.confirmRaters', async (ctx, input: { reviewId: Id; nominees?: readonly Nominee[] }) => {
  const review = await lockReview(ctx, input.reviewId);
  const actor = await operator(ctx, review);
  ctx.expectVersion(review.version);
  if (!['nominating', 'collecting'].includes(review.state)) throw refuse('domain_rule_violated', 'nomination_closed');
  const cycle = reviewCycle(await findCycle(ctx, review.cycleId), review);
  if (today(ctx.clock, cycle.timeZone) > cycle.schedule.answeringCutoff) throw refuse('domain_rule_violated', 'cutoff_passed');
  const version = await findTemplateVersion(ctx, cycle.templateVersionId);
  await addNominees(ctx, review, version.definition, input.nominees ?? [], actor === 'manager' ? 'added_by_manager' : 'added_by_hr');
  await stage(ctx, review, version.definition, actor);
  return { reviewId: review.id };
});

export async function lockRater(ctx: CommandContext, id: Id) {
  const [row] = await ctx.tx.select().from(performanceReviewRater)
    .where(and(eq(performanceReviewRater.organizationId, ctx.organization.id), eq(performanceReviewRater.id, id)));
  if (!row) throw notFound('performance_rater');
  const review = await lockReview(ctx, row.reviewId);
  const [rater] = await ctx.tx.select().from(performanceReviewRater).where(eq(performanceReviewRater.id, id)).for('update');
  if (!rater) throw notFound('performance_rater');
  return { review, rater };
}

async function ownAnonymous(ctx: CommandContext, id: Id) {
  requirePermission(ctx, PERFORMANCE_PARTICIPATE);
  const { review, rater } = await lockRater(ctx, id);
  if (!isAnonymousRelation(rater.relation) || await linkedPersonOf(ctx) !== rater.personId) throw notFound('performance_rater');
  await readOwnAnonymousRater(ctx, rater);
  return { review, rater };
}

export const acknowledgeNotice = defineCommand('performance.acknowledgeNotice', async (ctx, input: { raterId: Id }) => {
  const { review, rater } = await ownAnonymous(ctx, input.raterId);
  if (review.state !== 'collecting' || !['invited', 'in_progress'].includes(rater.state)) throw refuse('domain_rule_violated', 'form_not_open');
  await ctx.tx.update(performanceReviewRater).set({ noticeVersion: NOTICE_VERSION, state: 'in_progress', version: rater.version + 1 }).where(eq(performanceReviewRater.id, rater.id));
  await recordAuditEvent(ctx, { action: 'performance.rater.notice_acknowledged', subject: { kind: raterKind, id: rater.id, personId: rater.personId },
    changes: [{ table: performanceReviewRater, id: rater.id, fields: [performanceReviewRater.noticeVersion] }],
  });
  return { raterId: rater.id };
});

async function setAside(ctx: CommandContext, review: Review, rater: Rater, state: 'declined' | 'withdrawn' | 'not_included', reason?: Rater['declineReason']) {
  if (rater.admissionId) await withdrawAdmission(ctx, { admissionId: rater.admissionId, reason: reason ?? state });
  await ctx.tx.update(performanceReviewRater).set({ state, declineReason: reason ?? null, version: rater.version + 1 }).where(eq(performanceReviewRater.id, rater.id));
  await recordAuditEvent(ctx, { action: `performance.rater.${state}`, subject: { kind: raterKind, id: rater.id, personId: rater.personId },
    changes: [{ table: performanceReviewRater, id: rater.id, fields: [{ column: performanceReviewRater.state, from: rater.state, to: state }] }], reason: reason ?? undefined,
  });
  await advanceInput(ctx, review);
  return { raterId: rater.id, state };
}

export const declineRating = defineCommand('performance.declineRating', async (ctx, input: { raterId: Id; reason: NonNullable<Rater['declineReason']> }) => {
  const { review, rater } = await ownAnonymous(ctx, input.raterId);
  if (rater.state !== 'invited' || !['collecting', 'nominating'].includes(review.state)) throw refuse('domain_rule_violated', 'form_not_open');
  if (!DECLINE_REASONS.includes(input.reason)) throw refuse('invalid_input', 'invalid_decline_reason', ['reason']);
  return setAside(ctx, review, rater, 'declined', input.reason);
});

export const removeRater = defineCommand('performance.removeRater', async (ctx, input: { raterId: Id }) => {
  const { review, rater } = await lockRater(ctx, input.raterId);
  await operator(ctx, review);
  ctx.expectVersion(rater.version);
  if (rater.state === 'submitted') throw refuse('domain_rule_violated', 'anonymous_answer_final');
  if (!isAnonymousRelation(rater.relation) || !['nominating', 'collecting'].includes(review.state)
    || !['proposed', 'invited', 'in_progress'].includes(rater.state)) throw refuse('domain_rule_violated', 'nomination_closed');
  return setAside(ctx, review, rater, rater.state === 'proposed' ? 'not_included' : 'withdrawn');
});

export const nomineeOptions = defineQuery('performance.nomineeOptions', async (ctx, input: { reviewId: Id; text: string }) => {
  const { row, role } = await readReview(ctx, input.reviewId);
  if (!['reviewee', 'reviewing_manager', 'hr'].includes(role) || !['nominating', 'collecting'].includes(row.state)) throw notFound('performance_review');
  const on = today(ctx.clock, (await findCycle(ctx, row.cycleId)).timeZone);
  const options = await people(ctx).search(ctx, { text: input.text.trim(), on, limit: 20 });
  const matches = [];
  for (const option of options) {
    if (option.personId === row.personId || option.personId === row.reviewingManagerPersonId || !await linkedUserOf(ctx, option.personId)) continue;
    matches.push({ personId: option.personId, displayName: option.displayName });
  }
  return matches;
});

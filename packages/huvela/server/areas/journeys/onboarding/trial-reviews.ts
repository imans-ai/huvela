/**
 * Trial Reviews (this area's, never performance's).
 *
 * - `watchTrial(ctx, { relationshipId })`: called when a relationship is confirmed, a Movement is
 *   applied or an onboarding Journey opens; reads the trial term the contract terms carry (port
 *   `trialTerms`) and schedules `journeys.trialReviewDue` the lead time before its end (10 days),
 *   or opens the review at once when that day has come. A later term (after an extension) gets a
 *   review of its own.
 * - `onTrialReviewDue` (due work): opens the review of a term that still ends then, tells the
 *   manager, and schedules `journeys.trialReviewEscalation`.
 * - `recommendTrialOutcome(ctx, { trialReviewId, outcome, extendTo?, note? })`: the subject's line
 *   manager (or HR) recommends `extend` (to a later end), `keep` or `end`; it opens the Approval
 *   Case of the Request Type `journeys.trial_decision` (one HR stage). A new recommendation amends
 *   the open case.
 * - `decideTrialReview` (the Request Type's `onResolved`, in the deciding transaction): approved,
 *   the recommendation is the outcome: `extend` and `keep` draft their `contract_change` Movement
 *   (port `trialMovements`), `end` is left to the offboarding group (event
 *   `journeys.trialReview.decided.v1`); rejected, returned or closed undecided, the review waits for
 *   a new recommendation.
 * - `onTrialReviewEscalation` (due work): three days before the end HR is told; the day after the
 *   end an undecided review is `lapsed`, which decides nothing.
 *
 * The manager and HR (`huvela.journeys.view` with `employment`) read reviews; the newcomer and the
 * buddy do not.
 */
import type { PermissionCode } from '@imans/app-kit';
import { and, eq, inArray } from 'drizzle-orm';
import { linkedPersonOf, profileHolders } from '../../../kernel/access';
import { type Resolution, defineRequestType, openCase } from '../../../kernel/approvals';
import { recordAuditEvent } from '../../../kernel/audit';
import { type CommandContext, type OperationContext, defineCommand } from '../../../kernel/http';
import { type Id, newId } from '../../../kernel/ids';
import { emit } from '../../../kernel/notifications';
import { publish } from '../../../kernel/outbox';
import { people } from '../../../kernel/people-port';
import { cancel, schedule } from '../../../kernel/scheduler';
import { LocalDate, TimeZone } from '../../../kernel/time';
import { HR_PROFILE, JOURNEYS_MANAGE, TEAM_USE, journeysToday } from '../engine/kinds';
import { type TrialOutcome, TRIAL_OUTCOMES, recommendationProblem, trialReviewDays, trialReviewStep } from './domain/model';
import { trialReviewDecided, trialReviewOpened } from './events';
import { TRIAL_DECISION, TRIAL_REVIEWS_PAGE, noPermission, notFound, refuse, trialReviewKind } from './kinds';
import { trialReviewDueType, trialReviewEscalatedType } from './notices';
import { trialMovementsPort, trialOn, trialResultsPort } from './ports';
import { journeysTrialReview } from './schema';
import { hrReaches, managesOn, subjectOf } from './standing';
import { trialReviewDueWork, trialReviewEscalationWork } from './work';

export type TrialReviewRow = typeof journeysTrialReview.$inferSelect;

const ofOrganization = (ctx: OperationContext) => eq(journeysTrialReview.organizationId, ctx.organization.id);

export const auditSubject = (row: TrialReviewRow) => ({
  kind: trialReviewKind, id: row.id, personId: row.personId, employmentRelationshipId: row.relationshipId, legalEntityId: row.legalEntityId,
});

const caseSubject = (row: TrialReviewRow) => ({ kind: trialReviewKind, id: row.id, personId: row.personId, relationshipId: row.relationshipId, legalEntityId: row.legalEntityId });

export async function findTrialReview(ctx: OperationContext, id: Id, options: { lock?: boolean } = {}): Promise<TrialReviewRow> {
  const query = ctx.tx.select().from(journeysTrialReview).where(and(ofOrganization(ctx), eq(journeysTrialReview.id, id)));
  const [row] = await (options.lock ? query.for('update') : query);
  if (!row) throw notFound('journeys_trial_review');
  return row;
}

export async function reviewsOfRelationships(ctx: OperationContext, relationshipIds: readonly Id[]): Promise<TrialReviewRow[]> {
  if (relationshipIds.length === 0) return [];
  return ctx.tx.select().from(journeysTrialReview)
    .where(and(ofOrganization(ctx), inArray(journeysTrialReview.relationshipId, [...relationshipIds])))
    .orderBy(journeysTrialReview.termEnd);
}

const dueKey = (relationshipId: Id, termEnd: LocalDate) => `trial-review-due:${relationshipId}:${termEnd}`;
const escalationKey = (id: Id) => `trial-review-escalation:${id}`;

/** Schedules the review of the trial term in force today, or opens it when its day has come. */
export async function watchTrial(ctx: CommandContext, input: { relationshipId: Id }): Promise<void> {
  const today = journeysToday(ctx);
  const term = await trialOn(ctx, { relationshipId: input.relationshipId, on: today });
  if (term === null || term === 'unknown') return;
  if (LocalDate.compare(term.end, today) < 0) return;
  const [existing] = await ctx.tx.select({ id: journeysTrialReview.id }).from(journeysTrialReview)
    .where(and(ofOrganization(ctx), eq(journeysTrialReview.relationshipId, input.relationshipId), eq(journeysTrialReview.termEnd, term.end)));
  if (existing) return;
  const { opensOn } = trialReviewDays(term.end);
  if (LocalDate.compare(opensOn, today) <= 0) {
    await openTrialReview(ctx, { relationshipId: input.relationshipId, termEnd: term.end, sequence: term.sequence });
    return;
  }
  await schedule(ctx, trialReviewDueWork, {
    subject: { kind: trialReviewKind, id: input.relationshipId },
    key: dueKey(input.relationshipId, term.end),
    due: { date: opensOn, timeZone: TimeZone.utc },
    payload: { relationshipId: input.relationshipId, termEnd: term.end },
  });
}

/** The due work: opens the review when the term still ends on that day. */
export async function onTrialReviewDue(ctx: CommandContext, input: { relationshipId: Id; termEnd: LocalDate }): Promise<void> {
  const term = await trialOn(ctx, { relationshipId: input.relationshipId, on: journeysToday(ctx) });
  if (term === null || term === 'unknown' || term.end !== input.termEnd) {
    // The term moved or ended: the review of the term in force, if any, is scheduled anew.
    await watchTrial(ctx, { relationshipId: input.relationshipId });
    return;
  }
  await openTrialReview(ctx, { relationshipId: input.relationshipId, termEnd: term.end, sequence: term.sequence });
}

/** Opens the review of one term (idempotent): tells the manager and schedules the escalation. */
export async function openTrialReview(ctx: CommandContext, input: { relationshipId: Id; termEnd: LocalDate; sequence: number; id?: Id }): Promise<TrialReviewRow> {
  const [existing] = await ctx.tx.select().from(journeysTrialReview)
    .where(and(ofOrganization(ctx), eq(journeysTrialReview.relationshipId, input.relationshipId), eq(journeysTrialReview.termEnd, input.termEnd)));
  if (existing) return existing;
  const employment = await people(ctx).employment(ctx, { relationshipId: input.relationshipId });
  if (!employment) throw notFound('journeys_trial_review');
  const id = input.id ?? newId();
  const [row] = await ctx.tx.insert(journeysTrialReview).values({
    id, organizationId: ctx.organization.id, ...subjectOf(employment), termEnd: input.termEnd, sequence: input.sequence,
  }).returning();
  const days = trialReviewDays(input.termEnd);
  await schedule(ctx, trialReviewEscalationWork, {
    subject: { kind: trialReviewKind, id },
    key: escalationKey(id),
    due: { date: days.escalatesOn, timeZone: TimeZone.utc },
    payload: { trialReviewId: id },
  });
  const manager = await people(ctx).managerOf(ctx, { relationshipId: input.relationshipId, on: journeysToday(ctx) });
  const managerPerson = manager.relationshipId ? (await people(ctx).employment(ctx, { relationshipId: manager.relationshipId }))?.personId ?? null : null;
  if (managerPerson) {
    await emit(ctx, {
      type: trialReviewDueType,
      recipients: [{ personId: managerPerson }],
      subject: caseSubject(row!),
      params: { termEndOn: input.termEnd },
      key: `trial-review-due:${id}`,
    });
  }
  await publish(ctx, trialReviewOpened, {
    subject: { kind: trialReviewKind, id },
    legalEntityId: employment.legalEntityId,
    data: { trialReviewId: id, relationshipId: input.relationshipId, termEnd: input.termEnd, sequence: input.sequence },
  });
  await recordAuditEvent(ctx, {
    action: 'journeys.trial_review.opened',
    subject: auditSubject(row!),
    changes: [{ table: journeysTrialReview, id, fields: [journeysTrialReview.termEnd, journeysTrialReview.sequence, { column: journeysTrialReview.state, to: 'open' }] }],
  });
  return row!;
}

/** Who may act on a review: its subject's line manager, or HR with the capability and `employment`. */
export async function reviewStanding(ctx: OperationContext, row: TrialReviewRow, capability: PermissionCode): Promise<{ manager: boolean; hr: boolean; personId: Id | null }> {
  const personId = await linkedPersonOf(ctx);
  const manager = personId !== null && personId !== row.personId && ctx.can(TEAM_USE)
    && await managesOn(ctx, { personId, relationshipId: row.relationshipId, days: [journeysToday(ctx)] });
  const hr = await hrReaches(ctx, { capability, subject: subjectOf(row), classes: ['employment'] });
  return { manager, hr, personId };
}

export interface RecommendTrialOutcomeInput {
  readonly trialReviewId: Id;
  readonly outcome: TrialOutcome;
  readonly extendTo?: LocalDate | null;
  readonly note?: string | null;
  readonly resultVersionId?: Id;
}

export interface TrialReviewChanged {
  readonly trialReviewId: Id;
  readonly state: TrialReviewRow['state'];
  readonly approvalCaseId: Id | null;
  readonly version: number;
}

const reviewChanged = (row: TrialReviewRow): TrialReviewChanged => ({ trialReviewId: row.id, state: row.state, approvalCaseId: row.approvalCaseId, version: row.version });

/** Records a recommendation and opens (or amends) its Approval Case, for the command and the demo. */
export async function recommendAs(ctx: CommandContext, row: TrialReviewRow, input: Omit<RecommendTrialOutcomeInput, 'trialReviewId'>): Promise<TrialReviewRow> {
  if (!(TRIAL_OUTCOMES as readonly string[]).includes(input.outcome)) throw refuse('invalid_input', 'trial_outcome', ['outcome']);
  const extendTo = input.extendTo ?? null;
  if (extendTo !== null && !LocalDate.is(extendTo)) throw refuse('invalid_input', 'extend_to_after_end', ['extendTo']);
  const problem = recommendationProblem({ state: row.state, termEnd: row.termEnd, today: journeysToday(ctx), recommendation: { outcome: input.outcome, extendTo } });
  if (problem === 'review_closed' || problem === 'review_lapsed') throw refuse('domain_rule_violated', problem);
  if (problem) throw refuse('invalid_input', problem, ['extendTo']);
  const note = input.note?.trim() || null;
  if (note !== null && note.length > 2000) throw refuse('invalid_input', 'note_too_long', ['note']);
  const results = trialResultsPort();
  const evidence = input.resultVersionId ? await results?.find(ctx, row) : null;
  if (input.resultVersionId && (!evidence || evidence.versionId !== input.resultVersionId || evidence.contested)) {
    throw refuse('invalid_input', 'performance_evidence_unavailable', ['resultVersionId']);
  }
  const version = row.version + 1;
  const opened = await openCase(ctx, {
    requestType: TRIAL_DECISION,
    subject: caseSubject(row),
    revision: String(version),
    facts: { outcome: input.outcome, legalEntity: row.legalEntityId, termEnd: row.termEnd },
  });
  if (opened.status === 'not_coverable') throw refuse('domain_rule_violated', 'trial_not_coverable');
  if (evidence) await results?.recordUse(ctx, { versionId: evidence.versionId, caseId: opened.caseId });
  const [after] = await ctx.tx.update(journeysTrialReview).set({
    state: 'recommended',
    recommendation: input.outcome,
    extendTo,
    recommendationNote: note,
    recommendedBy: ctx.actor.kind === 'user' ? ctx.actor.userId : null,
    recommendedAt: ctx.clock.now(),
    approvalCaseId: opened.caseId,
    version,
  }).where(and(ofOrganization(ctx), eq(journeysTrialReview.id, row.id))).returning();
  await recordAuditEvent(ctx, {
    action: 'journeys.trial_review.recommended',
    subject: auditSubject(row),
    changes: [{
      table: journeysTrialReview,
      id: row.id,
      fields: [{ column: journeysTrialReview.state, from: row.state, to: 'recommended' }, { column: journeysTrialReview.recommendation, to: input.outcome }, journeysTrialReview.extendTo, journeysTrialReview.approvalCaseId],
    }],
  });
  return after!;
}

export const recommendTrialOutcome = defineCommand('journeys.recommendTrialOutcome', async (ctx, input: RecommendTrialOutcomeInput): Promise<TrialReviewChanged> => {
  const row = await findTrialReview(ctx, input.trialReviewId, { lock: true });
  const standing = await reviewStanding(ctx, row, JOURNEYS_MANAGE);
  if (!standing.manager && !standing.hr) {
    if (standing.personId === row.personId) throw notFound('journeys_trial_review');
    throw noPermission(JOURNEYS_MANAGE);
  }
  ctx.expectVersion(row.version);
  return reviewChanged(await recommendAs(ctx, row, input));
});

/**
 * The effect of the decision (the Request Type's `onResolved`): approved, the recommended outcome
 * is applied; otherwise the review waits for a new recommendation. A case of an earlier revision
 * changes nothing.
 */
export async function decideTrialReview(ctx: CommandContext, resolution: Resolution): Promise<void> {
  const row = await findTrialReview(ctx, resolution.subject.id, { lock: true }).catch(() => null);
  if (!row || row.state !== 'recommended' || row.approvalCaseId !== resolution.caseId || resolution.revision !== String(row.version)) return;
  if (resolution.state !== 'approved') {
    const [after] = await ctx.tx.update(journeysTrialReview).set({ state: 'open', approvalCaseId: null, version: row.version + 1 })
      .where(and(ofOrganization(ctx), eq(journeysTrialReview.id, row.id))).returning();
    await recordAuditEvent(ctx, {
      action: `journeys.trial_review.${resolution.state === 'returned' ? 'returned' : 'not_approved'}`,
      subject: auditSubject(after!),
      changes: [{ table: journeysTrialReview, id: row.id, fields: [{ column: journeysTrialReview.state, from: 'recommended', to: 'open' }] }],
    });
    return;
  }
  const outcome = row.recommendation!;
  let movementId: Id | null = null;
  if (outcome === 'extend' || outcome === 'keep') {
    const port = trialMovementsPort();
    if (!port) throw refuse('domain_rule_violated', 'trial_movements_unavailable');
    movementId = await port.draft(ctx, { relationshipId: row.relationshipId, outcome, termEnd: row.termEnd, extendTo: row.extendTo });
  }
  const now = ctx.clock.now();
  const [after] = await ctx.tx.update(journeysTrialReview).set({ state: 'decided', outcome, decidedAt: now, movementId, version: row.version + 1 })
    .where(and(ofOrganization(ctx), eq(journeysTrialReview.id, row.id))).returning();
  await cancel(ctx, trialReviewEscalationWork, { key: escalationKey(row.id) });
  await publish(ctx, trialReviewDecided, {
    subject: { kind: trialReviewKind, id: row.id },
    legalEntityId: row.legalEntityId,
    data: { trialReviewId: row.id, relationshipId: row.relationshipId, termEnd: row.termEnd, outcome, movementId },
  });
  await recordAuditEvent(ctx, {
    action: 'journeys.trial_review.decided',
    subject: auditSubject(after!),
    changes: [{ table: journeysTrialReview, id: row.id, fields: [{ column: journeysTrialReview.state, from: 'recommended', to: 'decided' }, { column: journeysTrialReview.outcome, to: outcome }, journeysTrialReview.movementId] }],
  });
}

/** The due work: escalates HR three days before the end, records the lapse the day after. */
export async function onTrialReviewEscalation(ctx: CommandContext, input: { trialReviewId: Id }): Promise<void> {
  const row = await findTrialReview(ctx, input.trialReviewId, { lock: true }).catch(() => null);
  if (!row) return;
  const today = journeysToday(ctx);
  const step = trialReviewStep({ state: row.state, termEnd: row.termEnd, today, escalated: row.escalatedAt !== null });
  const days = trialReviewDays(row.termEnd);
  if (step === 'none') {
    if (row.state === 'open' || row.state === 'recommended') {
      const next = row.escalatedAt ? days.lapsesOn : days.escalatesOn;
      await schedule(ctx, trialReviewEscalationWork, { subject: { kind: trialReviewKind, id: row.id }, key: escalationKey(row.id), due: { date: next, timeZone: TimeZone.utc }, payload: { trialReviewId: row.id } });
    }
    return;
  }
  const now = ctx.clock.now();
  if (step === 'escalate') {
    await ctx.tx.update(journeysTrialReview).set({ escalatedAt: now }).where(and(ofOrganization(ctx), eq(journeysTrialReview.id, row.id)));
    const holders = await profileHolders(ctx, { profile: HR_PROFILE, subjects: [{ legalEntityId: row.legalEntityId, relationshipId: row.relationshipId }], dataClass: 'employment' });
    if (holders.length > 0) {
      await emit(ctx, {
        type: trialReviewEscalatedType,
        recipients: holders.map(holder => ({ userId: holder.userId })),
        subject: caseSubject(row),
        params: { termEndOn: row.termEnd },
        key: `trial-review-escalated:${row.id}`,
      });
    }
    await schedule(ctx, trialReviewEscalationWork, { subject: { kind: trialReviewKind, id: row.id }, key: escalationKey(row.id), due: { date: days.lapsesOn, timeZone: TimeZone.utc }, payload: { trialReviewId: row.id } });
    await recordAuditEvent(ctx, {
      action: 'journeys.trial_review.escalated',
      subject: auditSubject(row),
      changes: [{ table: journeysTrialReview, id: row.id, fields: [{ column: journeysTrialReview.escalatedAt, to: now }] }],
    });
    return;
  }
  await ctx.tx.update(journeysTrialReview).set({ state: 'lapsed', lapsedAt: now, version: row.version + 1 }).where(and(ofOrganization(ctx), eq(journeysTrialReview.id, row.id)));
  await recordAuditEvent(ctx, {
    action: 'journeys.trial_review.lapsed',
    subject: auditSubject(row),
    changes: [{ table: journeysTrialReview, id: row.id, fields: [{ column: journeysTrialReview.state, from: row.state, to: 'lapsed' }] }],
  });
}

/** The Request Type HR decides a Trial Review through: one HR stage, the administrator as fallback. */
export const trialDecisionRequestType = defineRequestType({
  key: TRIAL_DECISION,
  labelKey: 'huvela.journeys.onboarding.request_types.trial_decision',
  subjectKind: trialReviewKind,
  facts: { outcome: 'code', legalEntity: 'legal_entity', termEnd: 'date' },
  defaultRoute: {
    stages: [{
      key: 'hr',
      label: 'huvela.journeys.onboarding.stages.hr',
      approvers: [{ kind: 'profile_holders', profile: HR_PROFILE, dataClass: 'employment' }],
      quorum: { kind: 'any' },
      due: { amount: 3, unit: 'business_days' },
      reminders: [1],
    }],
    fallback: { kind: 'profile_holders', profile: 'administrator' },
    expiry: { amount: 30, unit: 'calendar_days' },
  },
  link: () => TRIAL_REVIEWS_PAGE,
  onResolved: decideTrialReview,
});

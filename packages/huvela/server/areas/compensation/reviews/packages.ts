/**
 * Decision Packages (ADR 0062, ADR 0175).
 *
 * - `submitPackage`: for one Legal Entity of a review in calibration, the immutable manifest of the
 *   current proposal revisions of its changed rows, with the facts its route reads, opens one
 *   Approval Case of the Request Type `compensation.decision_package`. Rows of anyone the route
 *   would ask go to a second package of the Legal Entity, which that person never decides; every
 *   row's Person is excluded from deciding the package it is in. Submitting again after a change
 *   is a new revision of the same package, which amends its case and restarts the route. A review
 *   whose over-budget mode is `block` refuses a package while a pool is over.
 * - On approval, in the deciding transaction: each row becomes one Authorized Movement (a
 *   `pay_change`, or a `job_change` for a promotion with its pay) under the authority kind
 *   `compensation.decision_package`, its letter is generated, and the release is scheduled for the
 *   review's release date. Unchanged rows of the Legal Entity are marked so. A rejection or a
 *   return sends the review back to calibration.
 * - The authority's verifier answers from the row's stored payload, so the package authorises
 *   exactly the Movement it approved; withdrawing one row leaves the others.
 */
import { and, eq } from 'drizzle-orm';
import { type Resolution, defineRequestType, openCase, previewRoute } from '../../../kernel/approvals';
import { authorize } from '../../../kernel/access';
import { recordAuditEvent } from '../../../kernel/audit';
import { HuvelaError } from '../../../kernel/errors';
import { type CommandContext, type OperationContext, defineCommand } from '../../../kernel/http';
import { Id, newId } from '../../../kernel/ids';
import { publish } from '../../../kernel/outbox';
import { schedule } from '../../../kernel/scheduler';
import { LocalDate, TimeZone } from '../../../kernel/time';
import { type AuthorizedPayload, authorityPayloadHash, authorizeMovement, withdrawAuthorized } from '../../people';
import { BASE_PAY } from '../structures/review';
import { meterOf, overBudgetOutcome } from './domain/budget';
import { increasePercent } from './domain/guidance';
import { packageFacts, splitForDeciders } from './domain/hierarchy';
import { MANAGE, actorOf, notFound, packageKind, refuse, requirePermission, requiredText, reviewToday } from './kinds';
import { generateLetter } from './letters';
import { type ProposeInput, proposedChanges, reviseStaleProposal } from './planning';
import { decisionPackageApproved, reviewReleaseCutOff } from './ports';
import { releaseDueWork } from './work';
import {
  type AuthorizedRowPayload, type ManifestRow, type PackageState, compensationReviewPackage, compensationReviewPackageManifest, compensationReviewParticipant,
  compensationReviewLetter, compensationReviewRevision,
} from './schema';
import {
  type ParticipantRow, type ReviewRow, findParticipant, findReview, participantSubject, participantsOf, poolsOf, requireState, reviewSubject, updateParticipant, updateReview, writeSubject,
} from './store';

export const DECISION_PACKAGE = 'compensation.decision_package';
/** The reference profile whose holders decide the specialist stage (shipped by `structures`). */
const SPECIALIST_PROFILE = 'compensation.compensation_specialist';
/** Days an unused authority may wait past the release date before it expires. */
const RELEASE_GRACE_DAYS = 30;

type PackageRow = typeof compensationReviewPackage.$inferSelect;

const FACTS = {
  legal_entity: 'legal_entity',
  budget_exceeded: 'boolean',
  exception_count: 'number',
  any_above_max: 'boolean',
  any_below_min: 'boolean',
  max_increase_percent: 'number',
  promotion_count: 'number',
  exception: 'boolean',
} as const;

const changed = (row: ParticipantRow): boolean => row.newAmount !== null && row.baseline.amount !== null && (row.newAmount !== row.baseline.amount || row.newJobId !== null);

/** The authority reference of a row: the participant, and the attempt (a stale row kept is authorised again). */
export const authorityRefOf = (participantId: Id, attempt: number): string => `${participantId}:${attempt}`;

function parseRef(ref: string): { participantId: Id; attempt: number } | null {
  const [id, attempt] = ref.split(':');
  if (!id || !attempt || !/^\d+$/.test(attempt)) return null;
  const parsed = /^[0-9a-f-]{36}$/.test(id) ? (id as Id) : null;
  return parsed ? { participantId: parsed, attempt: Number(attempt) } : null;
}

/** The people area's payload of a stored row payload. */
export const payloadOf = (stored: AuthorizedRowPayload): AuthorizedPayload => ({
  relationshipId: stored.relationshipId,
  type: stored.type,
  effectiveDate: stored.effectiveDate,
  reasonCode: stored.reasonCode,
  changes: stored.changes,
});

async function findPackage(ctx: OperationContext, id: Id, options: { lock?: boolean } = {}): Promise<PackageRow> {
  const query = ctx.tx.select().from(compensationReviewPackage)
    .where(and(eq(compensationReviewPackage.organizationId, ctx.organization.id), eq(compensationReviewPackage.id, id)));
  const [row] = options.lock ? await query.for('update') : await query;
  if (!row) throw notFound('compensation_review_package');
  return row;
}

export async function packagesOf(ctx: OperationContext, reviewId: Id): Promise<PackageRow[]> {
  return ctx.tx.select().from(compensationReviewPackage)
    .where(and(eq(compensationReviewPackage.organizationId, ctx.organization.id), eq(compensationReviewPackage.reviewId, reviewId)));
}

async function updatePackage(ctx: CommandContext, row: PackageRow, values: Partial<Omit<PackageRow, 'id' | 'organizationId' | 'createdAt' | 'version'>>): Promise<PackageRow> {
  const [updated] = await ctx.tx.update(compensationReviewPackage)
    .set({ ...values, version: row.version + 1 })
    .where(and(eq(compensationReviewPackage.organizationId, ctx.organization.id), eq(compensationReviewPackage.id, row.id)))
    .returning();
  return updated!;
}

/** Whether any pool holding rows of these units is over its authorised amount. */
async function budgetOver(ctx: OperationContext, reviewId: Id, participants: readonly ParticipantRow[]): Promise<boolean> {
  const pools = await poolsOf(ctx, reviewId);
  return pools.some((pool) => {
    const items = participants
      .filter(row => row.budgetUnitId === pool.budgetUnitId && row.currency === pool.currency && row.state === 'included' && row.consumption !== null)
      .map(row => ({ consumption: row.consumption!, stage: 'proposed' as const }));
    return meterOf(pool.authorised, items).over;
  });
}

export interface SubmittedPackage {
  readonly packageId: Id;
  readonly part: number;
  readonly revision: number;
  readonly approvalCaseId: Id | null;
  readonly rows: number;
}

export interface SubmitPackageResult {
  readonly packages: readonly SubmittedPackage[];
  /** Rows of the Legal Entity without a change: marked `unchanged` when nothing was proposed for anyone. */
  readonly unchanged: number;
}

/** Opens (or amends) the Decision Packages of one Legal Entity of a review in calibration. */
async function submit(ctx: CommandContext, input: { reviewId: Id; legalEntityId: Id }, replacement?: Id): Promise<SubmitPackageResult> {
  requirePermission(ctx, MANAGE);
  const review = await findReview(ctx, input.reviewId, { lock: true });
  requireState(review, replacement ? ['in_approval', 'approved'] : ['calibration', 'in_approval']);
  if (review.releaseDate > LocalDate.addDays(reviewToday(ctx), RELEASE_GRACE_DAYS)) throw refuse('domain_rule_violated', 'release_too_late', ['releaseDate']);
  if (!review.legalEntityIds.includes(input.legalEntityId)) throw refuse('invalid_input', 'legal_entity_not_in_review', ['legalEntityId']);
  const all = await participantsOf(ctx, review.id, { lock: true });
  const rows = all.filter(row => row.legalEntityId === input.legalEntityId && row.state === 'included' && row.landing === 'pending' && (!replacement || row.id === replacement));
  const changes = replacement ? rows : rows.filter(changed);
  const existing = (await packagesOf(ctx, review.id)).filter(item => item.legalEntityId === input.legalEntityId);
  if (!replacement && existing.some(item => item.part <= 2 && item.state === 'approved')) throw refuse('domain_rule_violated', 'package_decided', ['legalEntityId']);
  const over = await budgetOver(ctx, review.id, all);
  const outcome = overBudgetOutcome(review.settings.overBudget, { over });
  if (outcome === 'block') throw refuse('domain_rule_violated', 'budget_blocked', null);

  const cutoff = reviewReleaseCutOff();
  if (cutoff.status === 'supported') {
    const schedules = new Set<Id>();
    for (const row of changes) {
      const payload = await proposedChanges(ctx, row, review, { newAmount: row.newAmount!, newJobId: row.newJobId, components: row.components ?? {} });
      const base = payload.changes[BASE_PAY] as { payScheduleId?: unknown } | undefined;
      const scheduleId = Id.schema.safeParse(base?.payScheduleId);
      if (scheduleId.success) schedules.add(scheduleId.data);
    }
    for (const scheduleId of schedules) {
      const date = await cutoff.port(ctx, scheduleId, review.effectiveDate);
      if (date && LocalDate.max(review.releaseDate, reviewToday(ctx)) > date) throw refuse('domain_rule_violated', 'release_after_cutoff', ['releaseDate'], { date });
    }
  }

  if (changes.length === 0) {
    for (const row of rows) await updateParticipant(ctx, row, { landing: 'unchanged' });
    await recordAuditEvent(ctx, { action: 'compensation.review.no_change_recorded', subject: reviewSubject(review), reason: `${rows.length} rows without a change` });
    await settleReview(ctx, review);
    return { packages: [], unchanged: rows.length };
  }

  const factRows = changes.map(row => ({
    personId: row.personId,
    increasePercent: row.baseline.amount ? increasePercent(row.baseline.amount, row.newAmount!) : null,
    flags: row.flags ?? [],
    promotion: row.newJobId !== null || (row.components?.promotion !== undefined && row.components.promotion !== '0'),
  }));
  const factsOf = (selected: typeof factRows) => {
    const base = packageFacts(selected, over && outcome === 'exception');
    return { ...base, legal_entity: input.legalEntityId, exception: base.budget_exceeded || base.exception_count > 0 || base.any_above_max };
  };
  const preview = await previewRoute(ctx, { requestType: DECISION_PACKAGE, subject: { kind: packageKind, id: newId(), legalEntityId: input.legalEntityId }, facts: factsOf(factRows) });
  const deciders = new Set(preview.stages.flatMap(stage => stage.approvers.flatMap(approver => (approver.personId ? [approver.personId] : []))));
  const split = splitForDeciders(changes, deciders);

  const submitted: SubmittedPackage[] = [];
  for (const [index, part] of [split.ordinary, split.deciders].entries()) {
    if (part.length === 0) continue;
    const number = replacement ? Math.max(2, ...existing.map(item => item.part)) + 1 : index + 1;
    const partFacts = factsOf(factRows.filter(item => part.some(row => row.personId === item.personId)));
    const found = existing.find(item => item.part === number);
    let pkg: PackageRow;
    if (found) {
      pkg = await updatePackage(ctx, found, { revision: found.revision + 1, state: 'pending', facts: partFacts, submittedBy: actorOf(ctx), submittedAt: ctx.clock.now(), decidedAt: null });
    }
    else {
      const [created] = await ctx.tx.insert(compensationReviewPackage).values({
        organizationId: ctx.organization.id,
        reviewId: review.id,
        legalEntityId: input.legalEntityId,
        part: number,
        facts: partFacts,
        submittedBy: actorOf(ctx),
        submittedAt: ctx.clock.now(),
      }).returning();
      pkg = created!;
    }
    const revisions = await ctx.tx.select({ id: compensationReviewRevision.id, participantId: compensationReviewRevision.participantId, number: compensationReviewRevision.number })
      .from(compensationReviewRevision)
      .where(and(eq(compensationReviewRevision.organizationId, ctx.organization.id), eq(compensationReviewRevision.reviewId, review.id)));
    const manifest: ManifestRow[] = part.map((row) => {
      const revision = revisions.find(item => item.participantId === row.id && item.number === row.revision);
      if (!revision) throw new Error(`compensation: no revision ${row.revision} of row ${row.id}`);
      return { participantId: row.id, revisionId: revision.id, revision: row.revision };
    });
    const [written] = await ctx.tx.insert(compensationReviewPackageManifest).values({ organizationId: ctx.organization.id, packageId: pkg.id, revision: pkg.revision, rows: manifest }).returning({ id: compensationReviewPackageManifest.id });
    for (const row of part) await updateParticipant(ctx, row, { packageId: pkg.id });
    const opened = await openCase(ctx, {
      requestType: DECISION_PACKAGE,
      subject: { kind: packageKind, id: pkg.id, legalEntityId: input.legalEntityId },
      revision: `${pkg.id}:${pkg.revision}`,
      facts: partFacts,
      excludedPersons: [...new Set(part.map(row => row.personId))],
    });
    if (opened.status === 'not_coverable') throw refuse('domain_rule_violated', 'package_not_coverable', null);
    pkg = await updatePackage(ctx, pkg, { approvalCaseId: opened.caseId });
    submitted.push({ packageId: pkg.id, part: number, revision: pkg.revision, approvalCaseId: pkg.approvalCaseId, rows: part.length });
    await recordAuditEvent(ctx, {
      action: 'compensation.review.package_submitted',
      subject: { kind: packageKind, id: pkg.id, legalEntityId: input.legalEntityId },
      changes: [
        { table: compensationReviewPackage, id: pkg.id, fields: [compensationReviewPackage.revision, compensationReviewPackage.approvalCaseId] },
        { table: compensationReviewPackageManifest, id: written!.id, fields: [compensationReviewPackageManifest.rows] },
        ...part.map(row => ({ table: compensationReviewParticipant, id: row.id, fields: [compensationReviewParticipant.packageId] })),
      ],
    });
  }
  if (review.state === 'calibration') await updateReview(ctx, review, { state: 'in_approval' });
  return { packages: submitted, unchanged: rows.length - changes.length };
}

export const submitPackage = defineCommand('compensation.submitPackage', (ctx, input: { reviewId: Id; legalEntityId: Id }) => submit(ctx, input));

export const replaceStaleOutcome = defineCommand('compensation.replaceStaleOutcome', async (ctx, input: ProposeInput & { reason: string }) => {
  requirePermission(ctx, MANAGE);
  const preliminary = await findParticipant(ctx, input.participantId);
  const review = await findReview(ctx, preliminary.reviewId, { lock: true });
  requireState(review, ['in_approval', 'approved']);
  const row = await findParticipant(ctx, input.participantId, { lock: true });
  ctx.expectVersion(row.version);
  if (row.landing !== 'stale' && row.landing !== 'failed') throw refuse('domain_rule_violated', 'row_not_stale', ['participantId']);
  await authorize(ctx, { capability: MANAGE, subject: writeSubject(row), classes: ['compensation', 'compensation_planning'] });
  const reason = requiredText(input.reason, 'reason', 500);
  if (row.landing === 'failed' && row.movementId) await withdrawAuthorized(ctx, { movementId: row.movementId, reason });
  const revised = await reviseStaleProposal(ctx, review, row, { ...input, justification: input.justification || reason });
  await updateParticipant(ctx, revised.row, { landing: 'pending', movementId: null, communicatedAt: null });
  await recordAuditEvent(ctx, { action: 'compensation.review.stale_revised', subject: participantSubject(row), reason,
    changes: [{ table: compensationReviewRevision, id: revised.revisionId, fields: [compensationReviewRevision.number] }] });
  return submit(ctx, { reviewId: review.id, legalEntityId: row.legalEntityId }, row.id);
});

/** Approved once no package waits and every row has a landing state; called after each decision. */
async function settleReview(ctx: CommandContext, review: ReviewRow): Promise<void> {
  const fresh = await findReview(ctx, review.id, { lock: true });
  if (fresh.state !== 'in_approval' && fresh.state !== 'calibration') return;
  const packages = await packagesOf(ctx, fresh.id);
  const rows = await participantsOf(ctx, fresh.id);
  const waiting = packages.some(item => item.part <= 2 && item.state !== 'approved') || rows.some(row => row.state === 'included' && row.landing === 'pending');
  if (waiting) return;
  await updateReview(ctx, fresh, { state: 'approved' });
}

const RESOLVED_STATE: Readonly<Record<Resolution['state'], PackageState>> = {
  approved: 'approved',
  rejected: 'rejected',
  returned: 'returned',
  withdrawn: 'withdrawn',
  expired: 'withdrawn',
  cancelled: 'withdrawn',
};

/** Authorises one row's Movement, generates its letter; a row the Movement engine refuses is `failed` with the reason. */
async function authorizeRow(ctx: CommandContext, review: ReviewRow, row: ParticipantRow, attempt: number, letters: Id[] = []): Promise<ParticipantRow> {
  const proposal = { newAmount: row.newAmount!, newJobId: row.newJobId, components: row.components ?? {} };
  const changes = await proposedChanges(ctx, row, review, proposal).catch((error: unknown) => {
    if (error instanceof HuvelaError) return error;
    throw error;
  });
  if (changes instanceof HuvelaError) return updateParticipant(ctx, row, { landing: 'failed', landingNote: changes.i18nKey });
  const stored: AuthorizedRowPayload = { relationshipId: row.relationshipId, type: changes.type, effectiveDate: review.effectiveDate, reasonCode: changes.reasonCode, changes: changes.changes, currentAmount: changes.currentAmount, payUnit: changes.payUnit };
  const ref = authorityRefOf(row.id, attempt);
  let current = await updateParticipant(ctx, row, { authorizedPayload: stored, authorityRef: ref });
  try {
    const authorized = await authorizeMovement(ctx, {
      payload: payloadOf(stored),
      authority: { kind: DECISION_PACKAGE, ref },
      expiresOn: LocalDate.addDays(LocalDate.max(review.releaseDate, reviewToday(ctx)), RELEASE_GRACE_DAYS),
      origin: { area: 'compensation', ref: row.id },
    });
    current = await updateParticipant(ctx, current, { landing: 'ready', landingNote: null, movementId: authorized.movementId });
  }
  catch (error) {
    if (!(error instanceof HuvelaError) || (error.code !== 'domain_rule_violated' && error.code !== 'invalid_input')) throw error;
    return updateParticipant(ctx, current, { landing: 'failed', landingNote: error.i18nKey });
  }
  letters.push(await generateLetter(ctx, review, current, stored));
  return current;
}

/** The effect of a decided package, in the deciding transaction. */
export async function onPackageResolved(ctx: CommandContext, resolution: Resolution): Promise<void> {
  const pkg = await findPackage(ctx, resolution.subject.id, { lock: true });
  if (pkg.state !== 'pending' || pkg.approvalCaseId !== resolution.caseId) return;
  const next = RESOLVED_STATE[resolution.state];
  const updated = await updatePackage(ctx, pkg, { state: next, decidedAt: ctx.clock.now() });
  const review = await findReview(ctx, pkg.reviewId, { lock: true });
  const [manifest] = await ctx.tx.select().from(compensationReviewPackageManifest)
    .where(and(eq(compensationReviewPackageManifest.organizationId, ctx.organization.id), eq(compensationReviewPackageManifest.packageId, pkg.id), eq(compensationReviewPackageManifest.revision, pkg.revision)));
  const ids = (manifest?.rows ?? []).map(item => item.participantId);
  const rows = ids.length > 0 ? await participantsOf(ctx, review.id, { ids, lock: true }) : [];
  const letters: Id[] = [];
  const decided: Id[] = [];
  if (next === 'approved') {
    for (const row of rows) {
      if (row.landing !== 'pending' || row.packageId !== pkg.id) continue;
      const attempt = row.authorityRef ? (parseRef(row.authorityRef)?.attempt ?? 1) + 1 : 1;
      await authorizeRow(ctx, review, row, attempt, letters);
      decided.push(row.id);
    }
    if (pkg.part === 1) {
      const others = (await participantsOf(ctx, review.id)).filter(row => row.legalEntityId === pkg.legalEntityId && row.state === 'included' && row.landing === 'pending' && row.packageId === null);
      for (const row of others) {
        if (changed(row)) continue;
        await updateParticipant(ctx, row, { landing: 'unchanged' });
        decided.push(row.id);
      }
    }
    await schedule(ctx, releaseDueWork, {
      subject: reviewSubject(review),
      key: `release:${pkg.id}:${pkg.revision}`,
      due: { date: LocalDate.max(review.releaseDate, reviewToday(ctx)), timeZone: TimeZone.utc },
      payload: { reviewId: review.id },
    });
    await publish(ctx, decisionPackageApproved, { subject: { kind: packageKind, id: pkg.id }, legalEntityId: pkg.legalEntityId, data: { reviewId: review.id, packageId: pkg.id, legalEntityId: pkg.legalEntityId } });
    await settleReview(ctx, review);
  }
  else {
    for (const row of rows) {
      if (row.packageId !== pkg.id) continue;
      if (pkg.part > 2) await updateParticipant(ctx, row, { landing: 'stale', landingNote: 'replacement_not_approved' });
      else await updateParticipant(ctx, row, { packageId: null });
    }
    if (pkg.part <= 2 && review.state === 'in_approval') await updateReview(ctx, review, { state: 'calibration' });
  }
  await recordAuditEvent(ctx, {
    action: `compensation.review.package_${next}`,
    subject: { kind: packageKind, id: pkg.id, legalEntityId: pkg.legalEntityId },
    changes: [
      { table: compensationReviewPackage, id: pkg.id, fields: [{ column: compensationReviewPackage.state, from: pkg.state, to: updated.state }] },
      ...decided.map(id => ({ table: compensationReviewParticipant, id, fields: [compensationReviewParticipant.landing] })),
      ...letters.map(id => ({ table: compensationReviewLetter, id, fields: [compensationReviewLetter.html] })),
    ],
  });
}

/** Authorises a stale row again with the approved absolute pay and Job ("keeping the approved absolute pay lands without a new decision"). */
export async function reauthorizeRow(ctx: CommandContext, review: ReviewRow, row: ParticipantRow): Promise<ParticipantRow> {
  if (!row.packageId || (await findPackage(ctx, row.packageId)).state !== 'approved') throw refuse('domain_rule_violated', 'replacement_not_approved', ['participantId']);
  const attempt = row.authorityRef ? (parseRef(row.authorityRef)?.attempt ?? 1) + 1 : 1;
  return authorizeRow(ctx, review, { ...row, landing: 'pending' }, attempt);
}

/** The Request Type of a Decision Package. */
export const decisionPackageRequestType = defineRequestType({
  key: DECISION_PACKAGE,
  labelKey: 'huvela.compensation.reviews.request_type',
  subjectKind: packageKind,
  facts: FACTS,
  soleAuthority: false,
  defaultRoute: {
    stages: [
      {
        key: 'specialist',
        label: 'huvela.compensation.reviews.stages.specialist',
        approvers: [{ kind: 'profile_holders', profile: SPECIALIST_PROFILE, dataClass: 'compensation_planning' }],
        quorum: { kind: 'any' },
        due: { amount: 5, unit: 'business_days' },
        reminders: [3],
      },
      {
        key: 'budget_authority',
        label: 'huvela.compensation.reviews.stages.budget_authority',
        approvers: [{ kind: 'profile_holders', profile: 'administrator', dataClass: 'compensation_planning' }],
        quorum: { kind: 'any' },
        conditions: [{ fact: 'exception', operator: 'eq', value: true }],
        due: { amount: 5, unit: 'business_days' },
      },
    ],
    fallback: { kind: 'profile_holders', profile: 'administrator' },
    expiry: { amount: 60, unit: 'calendar_days' },
  },
  link: () => '/huvela/compensation/reviews',
  onResolved: onPackageResolved,
});

/**
 * The authority kind `compensation.decision_package` (ADR 0062, ADR 0175): an approved package
 * authorises exactly the Movement of each of its rows, at the package revision its case decided.
 */
export const decisionPackageAuthority = {
  kind: DECISION_PACKAGE,
  validForDays: 60,
  async verify(ctx: OperationContext, input: { readonly ref: string }) {
    const parsed = parseRef(input.ref);
    if (!parsed) return null;
    const [row] = await ctx.tx.select().from(compensationReviewParticipant)
      .where(and(eq(compensationReviewParticipant.organizationId, ctx.organization.id), eq(compensationReviewParticipant.id, parsed.participantId)))
      .limit(1);
    if (!row || !row.packageId || !row.authorizedPayload || row.authorityRef !== input.ref) return null;
    const [pkg] = await ctx.tx.select().from(compensationReviewPackage)
      .where(and(eq(compensationReviewPackage.organizationId, ctx.organization.id), eq(compensationReviewPackage.id, row.packageId)))
      .limit(1);
    if (!pkg) return null;
    return {
      resolved: pkg.state === 'approved' && row.state === 'included' && row.landing !== 'excluded',
      revision: `${pkg.id}:${pkg.revision}:${input.ref}`,
      relationshipId: row.relationshipId,
      types: [row.authorizedPayload.type],
      payloadHash: authorityPayloadHash(payloadOf(row.authorizedPayload)),
    };
  },
};

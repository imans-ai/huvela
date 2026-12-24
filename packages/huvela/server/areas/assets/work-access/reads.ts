/**
 * Reads of Work Access ("Pages and navigation" `/huvela/assets/work-access`): the access
 * Custodian's queue (to grant, removals due, failed removals, reviews overdue), the Work Access of
 * one relationship (the Person Record tab), the reviews waiting on a manager, and my own. Every row
 * is read through the access module; a removal's state is shown as requested, confirmed or failed,
 * never as "removed" before a confirmation.
 */
import { type SQL, and, asc, eq, inArray, lte, sql } from 'drizzle-orm';
import type { PermissionCode } from '@imans/app-kit';
import { linkedPersonOf, readWithAccess } from '../../../kernel/access';
import { type OperationContext, defineQuery } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import { Instant, type LocalDate, TimeZone } from '../../../kernel/time';
import { field } from '../equipment/access';
import { noPermission } from '../equipment/errors';
import { type HolderCard, holderCards } from '../equipment/holders';
import { type OwnerApproval, type ReviewState, type WorkAccessState, reviewOverdue } from './domain/model';
import { SELF_USE, WORK_ACCESS_REVIEW, WORK_ACCESS_VIEW, accessReviewKind, workAccessKind } from './kinds';
import { reviewerOf } from './reviews';
import { assetsAccessReview, assetsWorkAccess, assetsWorkResource } from './schema';

const today = (ctx: OperationContext) => Instant.inZone(ctx.clock.now(), TimeZone.utc).date;

export interface WorkAccessView {
  readonly id: Id;
  readonly relationshipId: Id;
  readonly holder: HolderCard | null;
  readonly workResourceId: Id;
  readonly resourceName: string;
  readonly resourceKind: string;
  readonly level: string;
  readonly levelLabel: string;
  readonly accountIdentifier: string | null;
  readonly state: WorkAccessState;
  readonly ownerApproval: OwnerApproval;
  readonly managerApproved: boolean;
  readonly requestedAt: string;
  readonly activatedAt: string | null;
  readonly removeAt: Instant | null;
  /** The removal's instant has passed without a confirmation (computed when read). */
  readonly removalLate: boolean;
  readonly removalConfirmedAt: string | null;
  readonly removalFailedAt: string | null;
  readonly failureNote: string | null;
  readonly nextReviewOn: LocalDate | null;
  /** Other open entitlements of the same Person to the same account: removing this one disables nothing. */
  readonly sharedAccount: boolean;
  readonly claimedBy: string | null;
  readonly version: number;
}

type AccessRow = typeof assetsWorkAccess.$inferSelect;

const assetsWorkAccessColumns = {
  id: assetsWorkAccess.id,
  organizationId: assetsWorkAccess.organizationId,
  createdAt: assetsWorkAccess.createdAt,
  relationshipId: assetsWorkAccess.relationshipId,
  personId: assetsWorkAccess.personId,
  legalEntityId: assetsWorkAccess.legalEntityId,
  workResourceId: assetsWorkAccess.workResourceId,
  level: assetsWorkAccess.level,
  accountIdentifier: assetsWorkAccess.accountIdentifier,
  state: assetsWorkAccess.state,
  requestedAt: assetsWorkAccess.requestedAt,
  approvalCaseId: assetsWorkAccess.approvalCaseId,
  managerApproved: assetsWorkAccess.managerApproved,
  ownerApproval: assetsWorkAccess.ownerApproval,
  approvedAt: assetsWorkAccess.approvedAt,
  activatedAt: assetsWorkAccess.activatedAt,
  removeAt: assetsWorkAccess.removeAt,
  removalReason: assetsWorkAccess.removalReason,
  removalConfirmedAt: assetsWorkAccess.removalConfirmedAt,
  removalFailedAt: assetsWorkAccess.removalFailedAt,
  failureNote: assetsWorkAccess.failureNote,
  evidenceDocumentIds: assetsWorkAccess.evidenceDocumentIds,
  journeyRef: assetsWorkAccess.journeyRef,
  nextReviewOn: assetsWorkAccess.nextReviewOn,
  requestedBy: assetsWorkAccess.requestedBy,
  activatedBy: assetsWorkAccess.activatedBy,
  removalRequestedBy: assetsWorkAccess.removalRequestedBy,
  removalConfirmedBy: assetsWorkAccess.removalConfirmedBy,
  claimedBy: assetsWorkAccess.claimedBy,
  version: assetsWorkAccess.version,
};

async function readAccess(ctx: OperationContext, input: { capability: PermissionCode; where: readonly SQL[]; selfOnly?: boolean }): Promise<AccessRow[]> {
  const rows = await readWithAccess<AccessRow>(ctx, {
    capability: input.capability,
    subjectKind: workAccessKind,
    subject: { record: assetsWorkAccess.id, person: assetsWorkAccess.personId, relationship: assetsWorkAccess.relationshipId, legalEntity: assetsWorkAccess.legalEntityId },
    tables: assetsWorkAccess,
    ...(input.selfOnly ? { selfOnly: true } : {}),
    query: ({ where, select }) => ctx.tx.select({ ...assetsWorkAccessColumns, ...select }).from(assetsWorkAccess)
      .where(and(eq(assetsWorkAccess.organizationId, ctx.organization.id), ...input.where, where))
      .orderBy(asc(assetsWorkAccess.requestedAt))
      .limit(500) as unknown as Promise<AccessRow[]>,
  });
  return rows.filter(row => row.accessHidden.length === 0) as unknown as AccessRow[];
}

async function views(ctx: OperationContext, rows: readonly AccessRow[], options: { cards?: boolean } = {}): Promise<WorkAccessView[]> {
  if (rows.length === 0) return [];
  const resources = new Map((await ctx.tx.select().from(assetsWorkResource)
    .where(and(eq(assetsWorkResource.organizationId, ctx.organization.id), inArray(assetsWorkResource.id, [...new Set(rows.map(row => row.workResourceId))])))).map(row => [row.id, row]));
  const cards = options.cards === false ? new Map<Id, HolderCard>() : await holderCards(ctx, rows.map(row => row.relationshipId), today(ctx));
  const identifiers = rows.flatMap(row => (row.accountIdentifier ? [row.accountIdentifier] : []));
  const siblings = identifiers.length === 0
    ? []
    : await ctx.tx.select({ id: assetsWorkAccess.id, personId: assetsWorkAccess.personId, workResourceId: assetsWorkAccess.workResourceId, accountIdentifier: assetsWorkAccess.accountIdentifier }).from(assetsWorkAccess)
        .where(and(eq(assetsWorkAccess.organizationId, ctx.organization.id), inArray(assetsWorkAccess.accountIdentifier, identifiers), inArray(assetsWorkAccess.state, ['active', 'approved'])));
  const now = ctx.clock.now();
  return rows.map((row) => {
    const resource = resources.get(row.workResourceId);
    return {
      id: row.id,
      relationshipId: row.relationshipId,
      holder: cards.get(row.relationshipId) ?? null,
      workResourceId: row.workResourceId,
      resourceName: resource?.name ?? '',
      resourceKind: resource?.kind ?? '',
      level: row.level,
      levelLabel: resource?.levels.find(level => level.code === row.level)?.label ?? row.level,
      accountIdentifier: row.accountIdentifier,
      state: row.state,
      ownerApproval: row.ownerApproval,
      managerApproved: row.managerApproved,
      requestedAt: row.requestedAt,
      activatedAt: row.activatedAt,
      removeAt: row.removeAt,
      removalLate: row.state === 'removal_requested' && row.removeAt !== null && Instant.isBefore(row.removeAt, now),
      removalConfirmedAt: row.removalConfirmedAt,
      removalFailedAt: row.removalFailedAt,
      failureNote: row.failureNote,
      nextReviewOn: row.nextReviewOn,
      sharedAccount: siblings.some(other => other.id !== row.id && other.personId === row.personId && other.workResourceId === row.workResourceId && other.accountIdentifier === row.accountIdentifier),
      claimedBy: row.claimedBy,
      version: row.version,
    };
  });
}

/** The Work Access of one relationship, newest first (the Person Record tab). */
export const workAccessOf = defineQuery('assets.workAccessOf', async (ctx, input: { relationshipId?: Id; personId?: Id; includeClosed?: boolean }): Promise<WorkAccessView[]> => {
  if (!ctx.can(WORK_ACCESS_VIEW)) throw noPermission(WORK_ACCESS_VIEW);
  const holder = input.relationshipId ? eq(assetsWorkAccess.relationshipId, input.relationshipId) : input.personId ? eq(assetsWorkAccess.personId, input.personId) : null;
  if (holder === null) return [];
  const rows = await readAccess(ctx, {
    capability: WORK_ACCESS_VIEW,
    where: [holder, ...(input.includeClosed ? [] : [inArray(assetsWorkAccess.state, ['requested', 'approved', 'active', 'removal_requested', 'removal_failed'])])],
  });
  return views(ctx, rows);
});

export interface ReviewView {
  readonly id: Id;
  readonly accessId: Id;
  readonly holder: HolderCard | null;
  readonly resourceName: string;
  readonly levelLabel: string;
  readonly dueOn: LocalDate;
  readonly overdue: boolean;
  readonly escalated: boolean;
  readonly state: ReviewState;
  readonly version: number;
}

async function reviews(ctx: OperationContext, capability: PermissionCode, where: readonly SQL[], reviewer?: Id): Promise<ReviewView[]> {
  type Row = { id: Id; workAccessId: Id; relationshipId: Id; dueOn: LocalDate; state: ReviewState; escalatedAt: string | null; version: number };
  const rows = await readWithAccess<Row>(ctx, {
    capability,
    subjectKind: accessReviewKind,
    subject: { record: assetsAccessReview.id, person: assetsAccessReview.personId, relationship: assetsAccessReview.relationshipId, legalEntity: assetsAccessReview.legalEntityId },
    tables: assetsAccessReview,
    query: ({ where: access, select }) => ctx.tx.select({
      id: assetsAccessReview.id,
      workAccessId: assetsAccessReview.workAccessId,
      relationshipId: assetsAccessReview.relationshipId,
      dueOn: assetsAccessReview.dueOn,
      state: assetsAccessReview.state,
      escalatedAt: assetsAccessReview.escalatedAt,
      version: assetsAccessReview.version,
      ...select,
    }).from(assetsAccessReview)
      .where(and(eq(assetsAccessReview.organizationId, ctx.organization.id), eq(assetsAccessReview.state, 'open'), ...where, access))
      .orderBy(asc(assetsAccessReview.dueOn)).limit(300),
  });
  const whole = rows.filter(row => field(row, 'workAccessId') !== null) as unknown as Row[];
  if (whole.length === 0) return [];
  const accesses = await ctx.tx.select({ id: assetsWorkAccess.id, relationshipId: assetsWorkAccess.relationshipId, name: assetsWorkResource.name, levels: assetsWorkResource.levels, level: assetsWorkAccess.level, owner: assetsWorkResource.ownerPersonId }).from(assetsWorkAccess)
    .innerJoin(assetsWorkResource, and(eq(assetsWorkResource.organizationId, assetsWorkAccess.organizationId), eq(assetsWorkResource.id, assetsWorkAccess.workResourceId)))
    .where(and(eq(assetsWorkAccess.organizationId, ctx.organization.id), eq(assetsWorkAccess.state, 'active'), inArray(assetsWorkAccess.id, whole.map(row => row.workAccessId))));
  const allowed = new Map<Id, (typeof accesses)[number]>();
  for (const access of accesses) {
    if (!reviewer || reviewer === await reviewerOf(ctx, access.relationshipId, access.owner)) allowed.set(access.id, access);
  }
  const on = today(ctx);
  const cards = await holderCards(ctx, [...allowed.values()].map(access => access.relationshipId), on);
  return whole.flatMap((row) => {
    const access = allowed.get(row.workAccessId);
    if (!access) return [];
    return [{
      id: row.id,
      accessId: row.workAccessId,
      holder: cards.get(access.relationshipId) ?? null,
      resourceName: access.name,
      levelLabel: access.levels.find(item => item.code === access.level)?.label ?? access.level,
      dueOn: row.dueOn,
      overdue: reviewOverdue(row.dueOn, on),
      escalated: row.escalatedAt !== null,
      state: row.state,
      version: row.version,
    }];
  });
}

/** The reviews waiting on the viewer as a line manager (`huvela.work_access.review`) or as a resource owner. */
export const reviewsDue = defineQuery('assets.reviewsDue', async (ctx, _input: Record<string, never>): Promise<ReviewView[]> => {
  if (!ctx.can(WORK_ACCESS_REVIEW)) throw noPermission(WORK_ACCESS_REVIEW);
  const me = await linkedPersonOf(ctx);
  return me === null ? [] : reviews(ctx, WORK_ACCESS_REVIEW, [], me);
});

/** Only the named owner sees these decisions, regardless of other reporting-line or Grant reach. */
export const ownerApprovalsDue = defineQuery('assets.ownerApprovalsDue', async (ctx, _input: Record<string, never>): Promise<WorkAccessView[]> => {
  if (!ctx.can(WORK_ACCESS_REVIEW)) throw noPermission(WORK_ACCESS_REVIEW);
  const me = await linkedPersonOf(ctx);
  if (!me) return [];
  const rows = await readAccess(ctx, {
    capability: WORK_ACCESS_REVIEW,
    where: [eq(assetsWorkAccess.state, 'requested'), eq(assetsWorkAccess.ownerApproval, 'pending'), sql`${assetsWorkAccess.personId} <> ${me}`,
      sql`${assetsWorkAccess.workResourceId} in (select ${assetsWorkResource.id} from ${assetsWorkResource} where ${assetsWorkResource.organizationId} = ${ctx.organization.id} and ${assetsWorkResource.ownerPersonId} = ${me})`],
  });
  return views(ctx, rows);
});

export interface AccessQueue {
  /** Approved, not yet confirmed active: someone has to grant it. */
  readonly toGrant: readonly WorkAccessView[];
  /** Waiting on an approval (the manager's case or the resource owner). */
  readonly awaitingApproval: readonly WorkAccessView[];
  /** Removals whose instant has come, not yet confirmed. */
  readonly removalsDue: readonly WorkAccessView[];
  /** Removals requested for later. */
  readonly removalsScheduled: readonly WorkAccessView[];
  readonly removalsFailed: readonly WorkAccessView[];
  /** Reviews unanswered past fourteen days. */
  readonly reviewsOverdue: readonly ReviewView[];
}

/** The access Custodian's queue. */
export const accessQueue = defineQuery('assets.accessQueue', async (ctx, input: { legalEntityId?: Id | null }): Promise<AccessQueue> => {
  if (!ctx.can(WORK_ACCESS_VIEW)) throw noPermission(WORK_ACCESS_VIEW);
  const scope = input.legalEntityId ? [eq(assetsWorkAccess.legalEntityId, input.legalEntityId)] : [];
  const rows = await readAccess(ctx, {
    capability: WORK_ACCESS_VIEW,
    where: [inArray(assetsWorkAccess.state, ['requested', 'approved', 'removal_requested', 'removal_failed']), ...scope],
  });
  const all = await views(ctx, rows);
  const now = ctx.clock.now();
  const due = (view: WorkAccessView) => view.removeAt !== null && !Instant.isAfter(view.removeAt, now);
  const overdueReviews = (await reviews(ctx, WORK_ACCESS_VIEW, [lte(assetsAccessReview.dueOn, today(ctx)), ...(input.legalEntityId ? [eq(assetsAccessReview.legalEntityId, input.legalEntityId)] : [])]))
    .filter(review => review.overdue);
  return {
    toGrant: all.filter(view => view.state === 'approved'),
    awaitingApproval: all.filter(view => view.state === 'requested'),
    removalsDue: all.filter(view => view.state === 'removal_requested' && due(view)),
    removalsScheduled: all.filter(view => view.state === 'removal_requested' && !due(view)),
    removalsFailed: all.filter(view => view.state === 'removal_failed'),
    reviewsOverdue: overdueReviews,
  };
});

/** My own Work Access, under the self rule only (For me › My equipment). */
export const myWorkAccess = defineQuery('assets.myWorkAccess', async (ctx, _input: Record<string, never>): Promise<WorkAccessView[]> => {
  if (!ctx.can(SELF_USE)) throw noPermission(SELF_USE);
  const me = await linkedPersonOf(ctx);
  if (me === null) return [];
  const rows = await readAccess(ctx, {
    capability: SELF_USE,
    selfOnly: true,
    where: [eq(assetsWorkAccess.personId, me), inArray(assetsWorkAccess.state, ['requested', 'approved', 'active', 'removal_requested', 'removal_failed'])],
  });
  return (await views(ctx, rows, { cards: false })).map(row => ({ ...row, failureNote: null, claimedBy: null, sharedAccount: false }));
});

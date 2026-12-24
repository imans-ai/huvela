/**
 * What the work-access group registers at boot, called from its composition file: subject kinds,
 * the resource-kind Catalog, the Request Type `assets.access_request`, notification types, due work,
 * the capability rules (a manager reviews and asks for the access of reports; seeing and fulfilling
 * needs a Grant), the level ranking the equipment group's Kit merge uses, and merge re-pointing.
 */
import { and, eq, sql } from 'drizzle-orm';
import { type InvolvementRule, registerCapability } from '../../../kernel/access';
import { registerRequestType } from '../../../kernel/approvals';
import { registerCatalogKind } from '../../../kernel/catalog';
import type { CommandContext } from '../../../kernel/http';
import { type Id, subjectKinds } from '../../../kernel/ids';
import { registerNotificationType } from '../../../kernel/notifications';
import { type MergeRepoint, registerMergeRepoint } from '../../../kernel/people-port';
import { registerWorkHandler } from '../../../kernel/scheduler';
import { registerResourceLevels } from '../equipment/ports';
import { WORK_ACCESS_CONFIGURE, WORK_ACCESS_FULFIL, WORK_ACCESS_REVIEW, WORK_ACCESS_VIEW, accessReviewKind, resourceKindCatalog, workAccessKind, workResourceKind } from './kinds';
import { WORK_ACCESS_NOTIFICATION_TYPES } from './notices';
import { accessRequestType, onRemovalDue } from './records';
import { rankLevels } from './resources';
import { onReviewDue, onReviewEscalation } from './reviews';
import { assetsAccessReview, assetsWorkAccess, assetsWorkResource } from './schema';
import { accessReviewDueWork, accessReviewEscalationWork, removalDueWork } from './work-kinds';

async function repoint(ctx: CommandContext, input: { readonly from: Id; readonly to: Id }): Promise<void> {
  const of = ctx.organization.id;
  await ctx.tx.update(assetsWorkAccess).set({ personId: input.to }).where(and(eq(assetsWorkAccess.organizationId, of), eq(assetsWorkAccess.personId, input.from)));
  await ctx.tx.update(assetsAccessReview).set({ personId: input.to }).where(and(eq(assetsAccessReview.organizationId, of), eq(assetsAccessReview.personId, input.from)));
  await ctx.tx.update(assetsWorkResource).set({ ownerPersonId: input.to }).where(and(eq(assetsWorkResource.organizationId, of), eq(assetsWorkResource.ownerPersonId, input.from)));
  await ctx.tx.update(assetsWorkResource).set({ custodianPersonId: input.to }).where(and(eq(assetsWorkResource.organizationId, of), eq(assetsWorkResource.custodianPersonId, input.from)));
}

const mergeRepoint: MergeRepoint = {
  module: 'assets-work-access',
  moves: [assetsWorkAccess.personId, assetsAccessReview.personId, assetsWorkResource.ownerPersonId, assetsWorkResource.custodianPersonId],
  repoint,
};

export function registerWorkAccess(): void {
  for (const kind of [workResourceKind, workAccessKind, accessReviewKind]) subjectKinds.register(kind, 'assets');
  registerCatalogKind(resourceKindCatalog);
  registerRequestType(accessRequestType);
  for (const type of WORK_ACCESS_NOTIFICATION_TYPES) registerNotificationType(type);
  registerWorkHandler(removalDueWork, async (ctx, work) => onRemovalDue(ctx, work.payload.accessId));
  registerWorkHandler(accessReviewDueWork, async (ctx, work) => onReviewDue(ctx, work.payload.accessId));
  registerWorkHandler(accessReviewEscalationWork, async (ctx, work) => onReviewEscalation(ctx, work.payload.reviewId));
  registerCapability(WORK_ACCESS_REVIEW, { owner: 'assets', self: 'none', manager: 'write' });
  registerCapability(WORK_ACCESS_VIEW, { owner: 'assets', self: 'none', manager: 'none' });
  registerCapability(WORK_ACCESS_FULFIL, { owner: 'assets', self: 'none', manager: 'none' });
  registerCapability(WORK_ACCESS_CONFIGURE, { owner: 'assets', self: 'none', manager: 'none' });
  registerResourceLevels(rankLevels);
  registerMergeRepoint(mergeRepoint);
}

export const accessReviewOwner: InvolvementRule = {
  id: 'assets.access_review_owner',
  subjectKind: accessReviewKind,
  roles: { resource_owner: ['directory', 'employment'] },
  capabilities: [WORK_ACCESS_REVIEW],
  members: (ctx, actor) => sql`select ${assetsAccessReview.id}, 'resource_owner'::text, null::date, null::date
      from ${assetsAccessReview}
      join ${assetsWorkAccess} on ${assetsWorkAccess.organizationId} = ${assetsAccessReview.organizationId} and ${assetsWorkAccess.id} = ${assetsAccessReview.workAccessId}
      join ${assetsWorkResource} on ${assetsWorkResource.organizationId} = ${assetsWorkAccess.organizationId} and ${assetsWorkResource.id} = ${assetsWorkAccess.workResourceId}
      where ${assetsAccessReview.organizationId} = ${ctx.organization.id} and ${assetsWorkResource.ownerPersonId} = ${actor} and ${assetsAccessReview.personId} <> ${actor}`,
};

export const accessRequestOwner: InvolvementRule = {
  id: 'assets.access_request_owner',
  subjectKind: workAccessKind,
  roles: { resource_owner: ['directory', 'employment'] },
  capabilities: [WORK_ACCESS_REVIEW],
  members: (ctx, actor) => sql`select ${assetsWorkAccess.id}, 'resource_owner'::text, null::date, null::date
      from ${assetsWorkAccess}
      join ${assetsWorkResource} on ${assetsWorkResource.organizationId} = ${assetsWorkAccess.organizationId} and ${assetsWorkResource.id} = ${assetsWorkAccess.workResourceId}
      where ${assetsWorkAccess.organizationId} = ${ctx.organization.id} and ${assetsWorkResource.ownerPersonId} = ${actor} and ${assetsWorkAccess.personId} <> ${actor}`,
};

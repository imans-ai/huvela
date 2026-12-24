import { and, eq, gte, inArray, isNull, lt, or } from 'drizzle-orm';
import { z } from 'zod';
import { linkedUsersOf } from '../../../kernel/access';
import { recordAuditEvent, writeAccessLog } from '../../../kernel/audit';
import { type CommandContext, type OperationContext, defineCommand, defineQuery } from '../../../kernel/http';
import { Id, defineSubjectKind } from '../../../kernel/ids';
import { defineNotificationType, emit } from '../../../kernel/notifications';
import { declarations, defineItemClock, listHolds, trackItem } from '../../../kernel/privacy';
import { Duration } from '../../../kernel/quantities';
import { Instant, LocalDate } from '../../../kernel/time';
import { defineWorkKind, schedule } from '../../../kernel/scheduler';
import { intranetComment, intranetCommentRevision } from '../interactions/schema';
import { variantsOf } from '../publications/content';
import { noPermission, notFound, refuse } from '../publications/errors';
import { spaceKind } from '../publications/kinds';
import { intranetPublication } from '../publications/schema';
import { communityRoles } from '../spaces/membership';
import { findSpace } from '../spaces/spaces';
import { intranetModerationAccess, intranetModerationCase } from './schema';

export const MODERATION_ACCESS = 'huvela.intranet.moderation_access';
export const MODERATION_APPROVE = 'huvela.intranet.moderation_approve';
type Access = typeof intranetModerationAccess.$inferSelect;
type Target = { id: Id };
export const accessKind = defineSubjectKind('intranet_moderation_access');
export const noticeWork = defineWorkKind('intranet.moderationAccessNotice', z.object({ id: Id.schema }));
export const endedNotice = defineNotificationType({
  key: 'intranet.moderation_access_ended',
  labelKey: 'huvela.intranet.communities.access_ended',
  titleKey: 'huvela.intranet.communities.access_ended',
  bodyKey: 'huvela.intranet.communities.access_ended_detail',
  channels: ['in_app'], mandatory: true, sensitivity: 'normal', params: {}, link: ({ subject }) => `/huvela/spaces/${subject.id}`,
});
export interface OpenModerationAccessInput {
  spaceId: Id;
  purpose: Access['purpose'];
  reason: string;
  reference?: string | null;
  from?: LocalDate | null;
  to?: LocalDate | null;
  caseId?: Id | null;
  holdId?: Id | null;
}

const denied = (rule = 'moderation_access_inactive') => refuse('no_access', rule);
const accessKey = (ctx: OperationContext, id: Id) => and(eq(intranetModerationAccess.organizationId, ctx.organization.id), eq(intranetModerationAccess.id, id));

export const accessRetention = defineItemClock({
  key: 'intranet.moderation_access_retention', activity: 'intranet.moderation_access', itemKind: accessKind,
  triggers: [{ field: 'endedOn', afterDays: 1826 }],
  async dispose(ctx, { item }) { await ctx.tx.delete(intranetModerationAccess).where(accessKey(ctx, item.id)); },
});

async function scheduleEnd(ctx: CommandContext, row: Access, end: Instant) {
  const item = { kind: accessKind, id: row.id };
  if (declarations().some(entry => entry.declaration.activity === accessRetention.activity)) {
    await trackItem(ctx, { clock: accessRetention, item, fields: { endedOn: LocalDate.parse(end.slice(0, 10)) } });
  }
  await schedule(ctx, noticeWork, { subject: item, key: `notice:${row.id}:${row.version}`, due: row.deferNoticeUntil && row.deferNoticeUntil > end ? row.deferNoticeUntil : end, payload: { id: row.id } });
}

function requireUser(ctx: OperationContext, permission: typeof MODERATION_ACCESS | typeof MODERATION_APPROVE | 'huvela.holds.manage') {
  if (ctx.actor.kind !== 'user' || !ctx.can(permission)) throw noPermission(permission);
  return ctx.actor.userId;
}

async function accessOf(ctx: OperationContext, id: Id, lock = false) {
  const query = ctx.tx.select().from(intranetModerationAccess).where(accessKey(ctx, id));
  const [row] = lock ? await query.for('update') : await query;
  if (!row) throw notFound('moderation_access');
  return row;
}

function checkExpiry(ctx: OperationContext, row: Access) {
  if (row.closedAt || !Instant.isAfter(row.expiresAt, ctx.clock.now())) throw denied();
}

async function audit(ctx: CommandContext, row: Access, action: string, changes: Parameters<typeof recordAuditEvent>[1]['changes']) {
  await recordAuditEvent(ctx, { action: `intranet.moderation_access.${action}`, subject: { kind: spaceKind, id: row.spaceId }, changes });
}

async function caseOf(ctx: OperationContext, spaceId: Id, caseId: Id | null) {
  if (!caseId) throw denied('open_case_required');
  const [row] = await ctx.tx.select().from(intranetModerationCase).where(and(eq(intranetModerationCase.organizationId, ctx.organization.id), eq(intranetModerationCase.spaceId, spaceId), eq(intranetModerationCase.id, caseId), eq(intranetModerationCase.state, 'open')));
  if (!row) throw denied('open_case_required');
  return row;
}

async function checkHold(ctx: OperationContext, row: Access) {
  if (row.purpose !== 'legal' || !row.holdId) throw denied('space_hold_required');
  const holds = await listHolds(ctx, {});
  if (!holds.some(hold => hold.id === row.holdId && hold.inForce && hold.instance?.kind === spaceKind && hold.instance.id === row.spaceId && !hold.personId && !hold.legalEntityId && !hold.activity)) throw denied('space_hold_required');
}

export const openModerationAccess = defineCommand('intranet.openModerationAccess', async (ctx, input: OpenModerationAccessInput) => {
  const requestedBy = requireUser(ctx, MODERATION_ACCESS);
  if (!['reported_item', 'ethics', 'legal', 'orphaned'].includes(input.purpose)) throw refuse('invalid_input', 'moderation_access_purpose');
  const space = await findSpace(ctx, input.spaceId);
  if (space.kind === 'representatives_board' || space.kind === 'welcome') throw notFound('space');
  if (space.kind !== 'community' || space.joinMode !== 'closed') throw denied('closed_community_required');
  const now = ctx.clock.now();
  const reason = input.reason.trim();
  const reference = input.reference?.trim() || null;
  if (!reason || reason.length > 1000 || (reference?.length ?? 0) > 240) throw refuse('invalid_input', 'moderation_access_reason');
  const full = input.purpose === 'ethics' || input.purpose === 'legal';
  if (full && (!reference || !input.from || !input.to || input.from > input.to)) throw refuse('invalid_input', 'moderation_access_scope');
  if (input.purpose === 'orphaned' && (await communityRoles(ctx, space)).some(role => role.role === 'owner')) throw denied('orphaned_community_required');
  const report = input.purpose === 'reported_item' ? await caseOf(ctx, space.id, input.caseId ?? null) : null;
  const expiresAt = Instant.plus(report?.openedAt ?? now, Duration.hours(report || !full ? 72 : 14 * 24));
  if (!Instant.isAfter(expiresAt, now)) throw denied();
  const [saved] = await ctx.tx.insert(intranetModerationAccess).values({ organizationId: ctx.organization.id, spaceId: space.id, purpose: input.purpose, caseId: report?.id, holdId: input.purpose === 'legal' ? input.holdId : null, reason, reference, windowFrom: full ? input.from : null, windowTo: full ? input.to : null, requestedBy, requestedAt: now, expiresAt }).returning();
  await audit(ctx, saved!, 'opened', [{ table: intranetModerationAccess, id: saved!.id, fields: [{ column: intranetModerationAccess.purpose, to: input.purpose }, { column: intranetModerationAccess.expiresAt, to: expiresAt }] }]);
  await scheduleEnd(ctx, saved!, expiresAt);
  return { id: saved!.id, expiresAt, version: saved!.version };
});

export const approveModerationAccess = defineCommand('intranet.approveModerationAccess', async (ctx, input: Target & { exportApproval?: boolean }) => {
  const approver = requireUser(ctx, input.exportApproval ? 'huvela.holds.manage' : MODERATION_APPROVE);
  const row = await accessOf(ctx, input.id, true);
  ctx.expectVersion(row.version);
  checkExpiry(ctx, row);
  if (row.requestedBy === approver) throw denied('moderation_access_self_approval');
  const version = row.version + 1;
  if (input.exportApproval) {
    if (!row.approvedBy || row.exportApprovedBy || row.approvedBy === approver) throw denied('independent_export_approval_required');
    await checkHold(ctx, row);
    await ctx.tx.update(intranetModerationAccess).set({ exportApprovedBy: approver, version }).where(accessKey(ctx, row.id));
    await audit(ctx, row, 'export_approved', [{ table: intranetModerationAccess, id: row.id, fields: [{ column: intranetModerationAccess.exportApprovedBy, to: approver }] }]);
  }
  else {
    if (row.approvedBy || (row.purpose !== 'legal' && row.purpose !== 'ethics')) throw denied('moderation_access_not_pending');
    const expiresAt = Instant.plus(ctx.clock.now(), Duration.hours(14 * 24));
    await ctx.tx.update(intranetModerationAccess).set({ approvedBy: approver, expiresAt, version }).where(accessKey(ctx, row.id));
    await audit(ctx, row, 'approved', [{ table: intranetModerationAccess, id: row.id, fields: [{ column: intranetModerationAccess.approvedBy, to: approver }, { column: intranetModerationAccess.expiresAt, to: expiresAt }] }]);
    await scheduleEnd(ctx, { ...row, version }, expiresAt);
  }
  return { id: row.id, version };
});

export const closeModerationAccess = defineCommand('intranet.closeModerationAccess', async (ctx, input: Target) => {
  const actor = requireUser(ctx, ctx.can(MODERATION_APPROVE) ? MODERATION_APPROVE : MODERATION_ACCESS);
  const row = await accessOf(ctx, input.id, true);
  ctx.expectVersion(row.version);
  if ((row.requestedBy !== actor && !ctx.can(MODERATION_APPROVE)) || row.closedAt) throw denied();
  const closedAt = ctx.clock.now();
  const version = row.version + 1;
  await ctx.tx.update(intranetModerationAccess).set({ closedAt, version }).where(accessKey(ctx, row.id));
  await audit(ctx, row, 'closed', [{ table: intranetModerationAccess, id: row.id, fields: [{ column: intranetModerationAccess.closedAt, to: closedAt }] }]);
  await scheduleEnd(ctx, { ...row, version }, closedAt);
  return { id: row.id, version };
});

export const deferModerationNotice = defineCommand('intranet.deferModerationNotice', async (ctx, input: Target & { until: Instant; reason: string }) => {
  requireUser(ctx, MODERATION_APPROVE);
  const row = await accessOf(ctx, input.id, true);
  ctx.expectVersion(row.version);
  const now = ctx.clock.now();
  const end = row.closedAt ?? row.expiresAt;
  const reason = input.reason.trim();
  if (!reason || reason.length > 1000 || row.ownersToldAt || input.until <= now || input.until > Instant.plus(end, Duration.hours(90 * 24))) throw refuse('invalid_input', 'moderation_notice_deferral');
  const version = row.version + 1;
  const [updated] = await ctx.tx.update(intranetModerationAccess).set({ deferNoticeUntil: input.until, version }).where(accessKey(ctx, row.id)).returning();
  await recordAuditEvent(ctx, { action: 'intranet.moderation_access.notice_deferred', subject: { kind: accessKind, id: row.id }, reason, changes: [{ table: intranetModerationAccess, id: row.id, fields: [{ column: intranetModerationAccess.deferNoticeUntil, to: input.until }] }] });
  await scheduleEnd(ctx, updated!, end);
  return { id: row.id, version };
});

export async function notifyAccessEnded(ctx: CommandContext, id: Id) {
  const [row] = await ctx.tx.select().from(intranetModerationAccess).where(accessKey(ctx, id)).for('update');
  if (!row || row.ownersToldAt) return;
  if (!row.approvedBy && (row.purpose === 'ethics' || row.purpose === 'legal')) return;
  const now = ctx.clock.now();
  if ((row.closedAt ?? row.expiresAt) > now || (row.deferNoticeUntil && row.deferNoticeUntil > now)) return;
  const space = await findSpace(ctx, row.spaceId);
  const owners = (await communityRoles(ctx, space)).filter(({ role }) => role === 'owner').map(({ personId }) => personId);
  const users = await linkedUsersOf(ctx, owners);
  const recipients = [...users.values()].map(userId => ({ userId }));
  if (recipients.length) await emit(ctx, { type: endedNotice, recipients, subject: { kind: spaceKind, id: row.spaceId }, params: {}, key: `intranet.moderation-access-ended:${row.id}` });
  await ctx.tx.update(intranetModerationAccess).set({ ownersToldAt: now }).where(accessKey(ctx, row.id));
  await audit(ctx, row, 'owners_notified', [{ table: intranetModerationAccess, id: row.id, fields: [{ column: intranetModerationAccess.ownersToldAt, to: now }] }]);
}

/** Explicit case-scoped projection. No widening of the ordinary feed, link or interaction rules. */
async function caseContent(ctx: OperationContext, id: Id, exporting: boolean) {
  const actor = requireUser(ctx, MODERATION_ACCESS);
  const row = await accessOf(ctx, id);
  checkExpiry(ctx, row);
  if (row.requestedBy !== actor) throw denied();
  const space = await findSpace(ctx, row.spaceId);
  if (space.kind === 'representatives_board' || space.kind === 'welcome') throw notFound('space');
  if (space.kind !== 'community' || space.joinMode !== 'closed') throw denied('closed_community_required');
  const orphaned = space.state === 'orphaned' || (space.state === 'active' && !(await communityRoles(ctx, space)).some(role => role.role === 'owner'));
  if (row.purpose === 'orphaned' && !orphaned) throw denied('orphaned_community_required');
  if ((row.purpose === 'legal' || row.purpose === 'ethics') && !row.approvedBy) throw denied();
  if (exporting) {
    if (!row.exportApprovedBy || orphaned) throw denied('independent_export_approval_required');
    await checkHold(ctx, row);
  }
  const report = row.purpose === 'reported_item' ? await caseOf(ctx, row.spaceId, row.caseId) : null;
  const window = row.windowFrom && row.windowTo ? and(gte(intranetPublication.publishedAt, Instant.parse(`${row.windowFrom}T00:00:00Z`)), lt(intranetPublication.publishedAt, Instant.parse(`${LocalDate.addDays(row.windowTo, 1)}T00:00:00Z`))) : undefined;
  const publications = orphaned
    ? []
    : await ctx.tx.select({ id: intranetPublication.id, versionId: intranetPublication.currentVersionId, publishedAt: intranetPublication.publishedAt })
        .from(intranetPublication).where(and(eq(intranetPublication.organizationId, ctx.organization.id), eq(intranetPublication.spaceId, space.id), eq(intranetPublication.lifecycle, 'published'), report ? eq(intranetPublication.id, report.publicationId) : window));
  const variants = await variantsOf(ctx, publications.flatMap(({ versionId }) => versionId ? [versionId] : []));
  const comments = publications.length
    ? await ctx.tx.select({ id: intranetComment.id, publicationId: intranetComment.publicationId, parentId: intranetComment.parentId, bodyHtml: intranetCommentRevision.bodyHtml })
        .from(intranetComment).innerJoin(intranetCommentRevision, and(eq(intranetCommentRevision.organizationId, intranetComment.organizationId), eq(intranetCommentRevision.commentId, intranetComment.id), eq(intranetCommentRevision.number, intranetComment.revisions)))
        .where(and(eq(intranetComment.organizationId, ctx.organization.id), inArray(intranetComment.publicationId, publications.map(item => item.id)), isNull(intranetComment.deletedAt), isNull(intranetComment.erasedAt), report?.targetKind === 'comment' ? or(eq(intranetComment.id, report.targetId), eq(intranetComment.parentId, report.targetId)) : undefined))
    : [];
  const items = publications.map(({ id, versionId, publishedAt }) => ({
    id,
    publishedAt,
    variants: versionId ? (variants.get(versionId) ?? []).map(({ locale, title, bodyHtml }) => ({ locale, title, bodyHtml })) : [],
    comments: comments.filter(comment => comment.publicationId === id).map(({ id, parentId, bodyHtml }) => ({ id, parentId, bodyHtml })),
  }));
  await writeAccessLog(ctx, { allowedBy: { rule: 'intranet.moderation_access' }, access: exporting ? 'export' : 'read', dataClasses: ['internal_content'], subjects: { kind: spaceKind, ids: [space.id] }, reason: `${row.id}: ${row.reason}` });
  return { space: { id: space.id, name: space.name, state: orphaned ? 'orphaned' as const : space.state }, items };
}

export const readModerationAccess = defineQuery('intranet.readModerationAccess', (ctx, input: Target) => caseContent(ctx, input.id, false));
export const exportSpace = defineQuery('intranet.exportSpace', (ctx, input: Target) => caseContent(ctx, input.id, true));

export const moderationAccessCases = defineQuery('intranet.moderationAccessCases', async (ctx, _input: Record<string, never>) => {
  const privileged = ctx.can(MODERATION_APPROVE) || ctx.can('huvela.holds.manage');
  const user = requireUser(ctx, ctx.can(MODERATION_APPROVE) ? MODERATION_APPROVE : ctx.can('huvela.holds.manage') ? 'huvela.holds.manage' : MODERATION_ACCESS);
  const rows = await ctx.tx.select().from(intranetModerationAccess).where(and(eq(intranetModerationAccess.organizationId, ctx.organization.id), privileged ? undefined : eq(intranetModerationAccess.requestedBy, user)));
  return { items: rows.map(({ id, spaceId, purpose, reference, expiresAt, version, approvedBy, exportApprovedBy, requestedBy, closedAt }) => ({ id, spaceId, purpose, reference, expiresAt, version, approved: approvedBy !== null, exportApproved: exportApprovedBy !== null, mine: requestedBy === user, closed: closedAt !== null || !Instant.isAfter(expiresAt, ctx.clock.now()) })) };
});

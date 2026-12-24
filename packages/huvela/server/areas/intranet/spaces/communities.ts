import { and, asc, eq, ne } from 'drizzle-orm';
import { z } from 'zod';
import { linkedPersonOf } from '../../../kernel/access';
import { recordAuditEvent } from '../../../kernel/audit';
import { type CommandContext, defineCommand } from '../../../kernel/http';
import { Id, defineSubjectKind } from '../../../kernel/ids';
import { declarations, trackItem } from '../../../kernel/privacy';
import { defineWorkKind, schedule } from '../../../kernel/scheduler';
import { Instant, type LocalDate, TimeZone } from '../../../kernel/time';
import { noPermission, notFound, refuse } from '../publications/errors';
import { INTRANET_SPACES_MANAGE, intranetToday, spaceKind } from '../publications/kinds';
import type { SpaceRow } from '../publications/visibility';
import { communityRoles, currentRoles, eligibleForCommunity, membershipOf } from './membership';
import { membershipClock, membershipKind, roleClock, roleKind } from './retention';
import { intranetCommunitySetting, intranetSpace, intranetSpaceLevel, intranetSpaceMembership, intranetSpaceRequest, intranetSpaceRole } from './schema';
import { cleanText, findSpace, spaceAudience } from './spaces';

type Request = typeof intranetSpaceRequest.$inferSelect;
type Membership = typeof intranetSpaceMembership.$inferSelect['state'];
type Role = typeof intranetSpaceRole.$inferSelect['role'];
type Level = typeof intranetSpaceLevel.$inferSelect['level'];
type Target = { id: Id };
type PersonTarget = Target & { personId: Id };

const denied = (rule = 'community_role_required') => refuse('no_access', rule);
const unavailable = () => refuse('domain_rule_violated', 'community_not_active');
const audit = (ctx: CommandContext, id: Id, action: string, changes: Parameters<typeof recordAuditEvent>[1]['changes']) =>
  recordAuditEvent(ctx, { action: `intranet.space.${action.replace(/[A-Z]/g, letter => `_${letter.toLowerCase()}`)}`, subject: { kind: spaceKind, id }, changes });

async function setMembership(ctx: CommandContext, id: Id, personId: Id, state: Membership) {
  const now = ctx.clock.now();
  const changed = { state, since: now, endedAt: state === 'removed' ? now : null };
  const [row] = await ctx.tx.insert(intranetSpaceMembership).values({ organizationId: ctx.organization.id, spaceId: id, personId, ...changed })
    .onConflictDoUpdate({ target: [intranetSpaceMembership.organizationId, intranetSpaceMembership.spaceId, intranetSpaceMembership.personId], set: changed }).returning();
  await audit(ctx, id, 'membershipChanged', [{ table: intranetSpaceMembership, id: row!.id, fields: [{ column: intranetSpaceMembership.state, to: state }, { column: intranetSpaceMembership.personId, to: personId }] }]);
  if (declarations().some(entry => entry.declaration.activity === membershipClock.activity)) {
    await trackItem(ctx, { clock: membershipClock, item: { kind: membershipKind, id: row!.id }, personIds: [personId], fields: { endedOn: state === 'removed' ? intranetToday(ctx) : null } });
  }
}

async function writeRole(ctx: CommandContext, id: Id, personId: Id, role: Role | null) {
  const now = ctx.clock.now();
  const ended = await ctx.tx.update(intranetSpaceRole).set({ endedAt: now }).where(and(currentRoles(ctx, id), eq(intranetSpaceRole.personId, personId))).returning();
  const change = ended.map(row => ({ table: intranetSpaceRole, id: row.id, fields: [{ column: intranetSpaceRole.endedAt, to: now }] }));
  if (role) {
    const [added] = await ctx.tx.insert(intranetSpaceRole).values({ organizationId: ctx.organization.id, spaceId: id, personId, role, startsAt: now, appointedBy: ctx.actor.kind === 'user' ? ctx.actor.userId : ctx.actor.principalId }).returning();
    await audit(ctx, id, 'roleAppointed', [{ table: intranetSpaceRole, id: added!.id, fields: [{ column: intranetSpaceRole.role, to: role }, { column: intranetSpaceRole.personId, to: personId }] }]);
  }
  if (change.length) await audit(ctx, id, 'roleEnded', change);
  if (declarations().some(entry => entry.declaration.activity === roleClock.activity)) {
    for (const row of ended) await trackItem(ctx, { clock: roleClock, item: { kind: roleKind, id: row.id }, personIds: [personId], fields: { endedOn: intranetToday(ctx) } });
  }
}

async function bump(ctx: CommandContext, row: SpaceRow, state = row.state) {
  const version = row.version + 1;
  await ctx.tx.update(intranetSpace).set({ version, state }).where(and(eq(intranetSpace.organizationId, ctx.organization.id), eq(intranetSpace.id, row.id)));
  await audit(ctx, row.id, state === 'orphaned' && row.state !== state ? 'orphaned' : 'changed', [{ table: intranetSpace, id: row.id, fields: [{ column: intranetSpace.state, from: row.state, to: state }, { column: intranetSpace.version, from: row.version, to: version }] }]);
  return { version, state };
}

export async function writeCommunity(ctx: CommandContext, proposal: Pick<Request, 'name' | 'description' | 'joinMode' | 'audienceVersionId' | 'personId'> & { newId?: Id }) {
  const { personId, name, description, joinMode, audienceVersionId } = proposal;
  const fields = { name, description, joinMode, audienceVersionId };
  const [row] = await ctx.tx.insert(intranetSpace).values({ organizationId: ctx.organization.id, id: proposal.newId, kind: 'community', ...fields }).returning();
  if (!await eligibleForCommunity(ctx, row!, personId)) throw denied('community_ineligible');
  await setMembership(ctx, row!.id, personId, 'member');
  await writeRole(ctx, row!.id, personId, 'owner');
  await audit(ctx, row!.id, 'created', [{ table: intranetSpace, id: row!.id, fields: [{ column: intranetSpace.joinMode, to: fields.joinMode }, { column: intranetSpace.name, to: fields.name }] }]);
  return row!.id;
}

export interface CreateCommunityInput {
  name: string;
  description?: string | null;
  mode: 'open' | 'closed';
  audience?: unknown;
}

export const createSpace = defineCommand('intranet.createSpace', async (ctx, input: CreateCommunityInput): Promise<{ status: 'created' | 'requested'; id: Id }> => {
  const personId = await linkedPersonOf(ctx);
  if (!personId || !ctx.can('huvela.intranet.view')) throw denied('community_ineligible');
  if (input.mode !== 'open' && input.mode !== 'closed') throw refuse('invalid_input', 'community_mode');
  const proposal = { name: cleanText(input.name, 120, 'name', true)!, description: cleanText(input.description, 1000, 'description', false), joinMode: input.mode, personId, audienceVersionId: input.audience == null ? null : await spaceAudience(ctx, { definition: input.audience, current: null }) };
  if (!await eligibleForCommunity(ctx, proposal, personId)) throw denied('community_ineligible');
  const [setting] = await ctx.tx.select().from(intranetCommunitySetting).where(eq(intranetCommunitySetting.organizationId, ctx.organization.id));
  if (ctx.can(INTRANET_SPACES_MANAGE) || setting?.allowCreation) return { status: 'created', id: await writeCommunity(ctx, proposal) };
  const [row] = await ctx.tx.insert(intranetSpaceRequest).values({ organizationId: ctx.organization.id, ...proposal }).returning();
  await audit(ctx, row!.id, 'requested', [{ table: intranetSpaceRequest, id: row!.id, fields: [{ column: intranetSpaceRequest.state, to: 'pending' }] }]);
  return { status: 'requested', id: row!.id };
});

export const setCommunityCreation = defineCommand('intranet.setCommunityCreation', async (ctx, input: { allow: boolean }) => {
  if (!ctx.can(INTRANET_SPACES_MANAGE)) throw noPermission(INTRANET_SPACES_MANAGE);
  const [row] = await ctx.tx.insert(intranetCommunitySetting).values({ organizationId: ctx.organization.id, allowCreation: input.allow })
    .onConflictDoUpdate({ target: intranetCommunitySetting.organizationId, set: { allowCreation: input.allow } }).returning();
  await audit(ctx, row!.id, 'creationSettingChanged', [{ table: intranetCommunitySetting, id: row!.id, fields: [{ column: intranetCommunitySetting.allowCreation, to: input.allow }] }]);
  return { allow: input.allow };
});

export const decideSpaceRequest = defineCommand('intranet.decideSpaceRequest', async (ctx, input: Target & { approve: boolean }) => {
  if (!ctx.can(INTRANET_SPACES_MANAGE)) throw noPermission(INTRANET_SPACES_MANAGE);
  const key = and(eq(intranetSpaceRequest.organizationId, ctx.organization.id), eq(intranetSpaceRequest.id, input.id));
  const [row] = await ctx.tx.select().from(intranetSpaceRequest).where(key).for('update');
  if (!row) throw notFound('space_request');
  ctx.expectVersion(row.version);
  if (row.state !== 'pending') throw refuse('domain_rule_violated', 'space_request_decided');
  if (row.personId === await linkedPersonOf(ctx)) throw denied('space_request_self_approval');
  const spaceId = input.approve ? await writeCommunity(ctx, row) : null;
  const state = input.approve ? 'approved' : 'declined';
  await ctx.tx.update(intranetSpaceRequest).set({ spaceId, state, version: row.version + 1 }).where(key);
  await audit(ctx, row.id, 'requestDecided', [{ table: intranetSpaceRequest, id: row.id, fields: [{ column: intranetSpaceRequest.state, to: state }] }]);
  return { spaceId, state, version: row.version + 1 };
});

async function locked(ctx: CommandContext, id: Id) {
  const row = await findSpace(ctx, id, { lock: true });
  if (row.kind !== 'community') throw refuse('domain_rule_violated', 'not_community');
  ctx.expectVersion(row.version);
  return row;
}

async function memberActor(ctx: CommandContext, row: SpaceRow) {
  const personId = await linkedPersonOf(ctx);
  if (!personId || !ctx.can('huvela.intranet.view') || !await eligibleForCommunity(ctx, row, personId)) throw denied('community_ineligible');
  return personId;
}

async function requireRole(ctx: CommandContext, row: SpaceRow, owner = false) {
  const personId = await memberActor(ctx, row);
  if (!(await communityRoles(ctx, row)).some(role => role.personId === personId && (!owner || role.role === 'owner'))) throw denied();
}

async function requireActive(ctx: CommandContext, row: SpaceRow) {
  if (row.state !== 'active' || !(await communityRoles(ctx, row)).some(role => role.role === 'owner')) throw unavailable();
}

export const join = defineCommand('intranet.join', async (ctx, input: Target) => {
  const row = await locked(ctx, input.id);
  const personId = await memberActor(ctx, row);
  await requireActive(ctx, row);
  const previous = (await membershipOf(ctx, row.id, personId))?.state;
  if (previous === 'member' || previous === 'requested') throw refuse('domain_rule_violated', 'membership_already_exists');
  const membership = row.joinMode === 'open' || previous === 'invited' ? 'member' : 'requested';
  await setMembership(ctx, row.id, personId, membership);
  return { ...await bump(ctx, row), membership };
});

export async function endMembership(ctx: CommandContext, row: SpaceRow, personId: Id) {
  await setMembership(ctx, row.id, personId, 'removed');
  await writeRole(ctx, row.id, personId, null);
  const owners = (await communityRoles(ctx, row)).some(role => role.role === 'owner');
  return bump(ctx, row, row.state === 'archived' || owners ? row.state : 'orphaned');
}

export async function reconcileCommunityMemberships(ctx: CommandContext, personId: Id): Promise<number> {
  const memberships = await ctx.tx.select({ spaceId: intranetSpaceMembership.spaceId }).from(intranetSpaceMembership)
    .where(and(eq(intranetSpaceMembership.organizationId, ctx.organization.id), eq(intranetSpaceMembership.personId, personId), ne(intranetSpaceMembership.state, 'removed'))).orderBy(asc(intranetSpaceMembership.spaceId));
  let ended = 0;
  for (const { spaceId } of memberships) {
    const row = await findSpace(ctx, spaceId, { lock: true });
    const current = await membershipOf(ctx, spaceId, personId);
    if (!current || current.state === 'removed' || await eligibleForCommunity(ctx, row, personId)) continue;
    await endMembership(ctx, row, personId);
    ended++;
  }
  return ended;
}

export const communityReconcile = defineWorkKind('intranet.communityReconcile', z.object({ personId: Id.schema }));
const personKind = defineSubjectKind('person');

export async function onCommunityPersonChanged(ctx: CommandContext, input: { personId: Id; effectiveDate: LocalDate }) {
  if (input.effectiveDate > intranetToday(ctx)) {
    await schedule(ctx, communityReconcile, { subject: { kind: personKind, id: input.personId }, key: `community-reconcile:${input.personId}:${input.effectiveDate}`, due: Instant.startOfDay(input.effectiveDate, TimeZone.utc), payload: { personId: input.personId } });
    return;
  }
  await reconcileCommunityMemberships(ctx, input.personId);
}

export const leave = defineCommand('intranet.leave', async (ctx, input: Target) => {
  const row = await locked(ctx, input.id);
  const personId = await linkedPersonOf(ctx);
  const membership = personId && await membershipOf(ctx, row.id, personId);
  if (!personId || !membership || membership.state === 'removed') throw denied('membership_required');
  return endMembership(ctx, row, personId);
});

export const invite = defineCommand('intranet.invite', async (ctx, input: PersonTarget) => {
  const row = await locked(ctx, input.id);
  await requireRole(ctx, row);
  await requireActive(ctx, row);
  if (!await eligibleForCommunity(ctx, row, input.personId)) throw denied('community_ineligible');
  const previous = (await membershipOf(ctx, row.id, input.personId))?.state;
  if (previous && previous !== 'removed') throw refuse('domain_rule_violated', 'membership_already_exists');
  await setMembership(ctx, row.id, input.personId, 'invited');
  return bump(ctx, row);
});

export const decideJoinRequest = defineCommand('intranet.decideJoinRequest', async (ctx, input: PersonTarget & { approve: boolean }) => {
  const row = await locked(ctx, input.id);
  await requireRole(ctx, row);
  await requireActive(ctx, row);
  if ((await membershipOf(ctx, row.id, input.personId))?.state !== 'requested') throw notFound('join_request');
  if (input.approve && !await eligibleForCommunity(ctx, row, input.personId)) throw denied('community_ineligible');
  await setMembership(ctx, row.id, input.personId, input.approve ? 'member' : 'removed');
  return bump(ctx, row);
});

export const setSpaceRole = defineCommand('intranet.setSpaceRole', async (ctx, input: PersonTarget & { role: Role | null }) => {
  const row = await locked(ctx, input.id);
  if (row.state === 'archived') throw unavailable();
  const hasOwner = (await communityRoles(ctx, row)).some(role => role.role === 'owner');
  if (hasOwner || !ctx.can(INTRANET_SPACES_MANAGE) || input.role !== 'owner') await requireRole(ctx, row, true);
  if (!await eligibleForCommunity(ctx, row, input.personId) || (await membershipOf(ctx, row.id, input.personId))?.state !== 'member') throw denied('membership_required');
  await writeRole(ctx, row.id, input.personId, input.role);
  return bump(ctx, row, (await communityRoles(ctx, row)).some(role => role.role === 'owner') ? 'active' : 'orphaned');
});

export const setSpaceLevel = defineCommand('intranet.setSpaceLevel', async (ctx, input: Target & { level: Level }) => {
  const row = await locked(ctx, input.id);
  const personId = await memberActor(ctx, row);
  if ((await membershipOf(ctx, row.id, personId))?.state !== 'member') throw denied('membership_required');
  const set = { level: input.level, lastVisitedAt: ctx.clock.now() };
  const [level] = await ctx.tx.insert(intranetSpaceLevel).values({ organizationId: ctx.organization.id, spaceId: row.id, personId, ...set })
    .onConflictDoUpdate({ target: [intranetSpaceLevel.organizationId, intranetSpaceLevel.spaceId, intranetSpaceLevel.personId], set }).returning();
  await audit(ctx, row.id, 'levelChanged', [{ table: intranetSpaceLevel, id: level!.id, fields: [{ column: intranetSpaceLevel.level, to: input.level }] }]);
  return { ...await bump(ctx, row), level: input.level };
});

export const setSpaceMemberList = defineCommand('intranet.setSpaceMemberList', async (ctx, input: Target & { show: boolean }) => {
  const row = await locked(ctx, input.id);
  await requireRole(ctx, row, true);
  await requireActive(ctx, row);
  await ctx.tx.update(intranetSpace).set({ showMembers: input.show }).where(and(eq(intranetSpace.organizationId, ctx.organization.id), eq(intranetSpace.id, row.id)));
  await audit(ctx, row.id, 'memberListChanged', [{ table: intranetSpace, id: row.id, fields: [{ column: intranetSpace.showMembers, to: input.show }] }]);
  return bump(ctx, row);
});

export const archiveSpace = defineCommand('intranet.archiveSpace', async (ctx, input: Target) => {
  const row = await locked(ctx, input.id);
  if (!ctx.can(INTRANET_SPACES_MANAGE)) await requireRole(ctx, row, true);
  if (row.state === 'archived') throw unavailable();
  return bump(ctx, row, 'archived');
});

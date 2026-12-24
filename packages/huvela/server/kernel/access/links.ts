/**
 * Links between Host Users and Persons (ADR 0008): explicit and audited, never by matching e-mail.
 * At most one link in force per user and per Person. Linking oneself is refused: a link gives the
 * self rule and, through the Person's relationships, the reporting-line rule, so it is access like
 * a Grant.
 */
import { type SQL, and, asc, eq, inArray, isNull, sql } from 'drizzle-orm';
import { recordAuditEvent } from '../audit';
import { HuvelaError } from '../errors';
import { type CommandContext, type ListPage, type OperationContext, defineCommand, defineQuery, matchesWords, pageOf, searchWords } from '../http';
import { type Id, newId } from '../ids';
import { publish } from '../outbox';
import { people } from '../people-port';
import type { Instant } from '../time';
import { accessChanged, actingUserId, recordSeenUser } from './context';
import { notFound, noPermission, refuse } from './errors';
import { personUserLinked } from './events';
import { personUserLinkKind } from './kinds';
import { requireManage, requireView } from './profiles';
import { accessGrant, accessSeenUser, personUserLink } from './schema';

export interface LinkView {
  readonly id: Id;
  readonly userId: string;
  readonly userName: string | null;
  readonly personId: Id;
  /** The Person's everyday name, when the people port knows it. */
  readonly personName: string | null;
  readonly linkedAt: Instant;
  readonly linkedBy: string;
  readonly reason: string | null;
  readonly version: number;
}

export interface SeenUserView {
  readonly userId: string;
  readonly name: string;
  readonly email: string | null;
  readonly firstSeenAt: Instant;
  readonly lastSeenAt: Instant;
  readonly personId: Id | null;
  readonly personName: string | null;
  /** Grants not ended yet. */
  readonly grants: number;
  /** The link in force, to end it with its version. */
  readonly link: { readonly id: Id; readonly version: number; readonly linkedAt: Instant; readonly reason: string | null } | null;
}

/** Everyday names of Persons through the people port; none while no port serves the Organization. */
export async function personNames(ctx: OperationContext, personIds: readonly Id[]): Promise<ReadonlyMap<Id, string>> {
  if (personIds.length === 0) return new Map();
  try {
    return await people(ctx).displayNames(ctx, { personIds: [...new Set(personIds)], purpose: 'everyday' });
  }
  catch (error) {
    if (HuvelaError.is(error, 'unsupported')) return new Map();
    throw error;
  }
}

/**
 * The names of Host Users Huvela has seen sign in, by user id, for screens that show who acted (the
 * audit and access-log viewers). Users never seen are left out; the caller shows their id.
 */
export async function seenUserNames(ctx: OperationContext, userIds: readonly string[]): Promise<ReadonlyMap<string, string>> {
  const ids = [...new Set(userIds)];
  if (ids.length === 0) return new Map();
  const rows = await ctx.tx.select({ userId: accessSeenUser.hostUserId, name: accessSeenUser.name }).from(accessSeenUser)
    .where(and(eq(accessSeenUser.organizationId, ctx.organization.id), inArray(accessSeenUser.hostUserId, ids)));
  return new Map(rows.map(row => [row.userId, row.name]));
}

/** Refuses a Person the people port does not know; accepts any while no port serves the Organization. */
async function requirePerson(ctx: OperationContext, personId: Id): Promise<void> {
  try {
    const names = await people(ctx).displayNames(ctx, { personIds: [personId], purpose: 'everyday' });
    if (!names.has(personId)) throw refuse('invalid_input', 'unknown_person', ['personId']);
  }
  catch (error) {
    if (!HuvelaError.is(error, 'unsupported')) throw error;
  }
}

async function activeLinks(ctx: OperationContext, where?: SQL) {
  return ctx.tx.select({ link: personUserLink, userName: accessSeenUser.name }).from(personUserLink)
    .leftJoin(accessSeenUser, and(eq(accessSeenUser.organizationId, personUserLink.organizationId), eq(accessSeenUser.hostUserId, personUserLink.hostUserId)))
    .where(and(eq(personUserLink.organizationId, ctx.organization.id), isNull(personUserLink.unlinkedAt), where))
    .orderBy(asc(personUserLink.linkedAt), asc(personUserLink.id));
}

async function views(ctx: OperationContext, rows: Awaited<ReturnType<typeof activeLinks>>): Promise<LinkView[]> {
  const names = await personNames(ctx, rows.map(row => row.link.personId));
  return rows.map(({ link, userName }) => ({
    id: link.id,
    userId: link.hostUserId,
    userName,
    personId: link.personId,
    personName: names.get(link.personId) ?? null,
    linkedAt: link.linkedAt,
    linkedBy: link.linkedBy,
    reason: link.reason,
    version: link.version,
  }));
}

/** Links a Host User to a Person (the demo persona switcher alone may link the actor). */
export async function insertLink(ctx: CommandContext, input: { userId: string; personId: Id; reason?: string | null; toSelf?: boolean; storyPerson?: boolean }): Promise<LinkView> {
  const actor = actingUserId(ctx);
  if (actor === null) throw noPermission('huvela.access.manage');
  if (input.userId === actor && !input.toSelf) throw refuse('domain_rule_violated', 'self_link', ['userId']);
  if (input.userId === actor && ctx.actor.kind === 'user') await recordSeenUser(ctx, { hostUserId: actor, name: ctx.actor.name, email: null });
  const [seen] = await ctx.tx.select({ id: accessSeenUser.id }).from(accessSeenUser)
    .where(and(eq(accessSeenUser.organizationId, ctx.organization.id), eq(accessSeenUser.hostUserId, input.userId)));
  if (!seen) throw refuse('invalid_input', 'unknown_user', ['userId']);
  // The demo seed links the story's own Persons, which exist whichever people port serves the request.
  if (!input.storyPerson) await requirePerson(ctx, input.personId);
  if ((await activeLinks(ctx, eq(personUserLink.hostUserId, input.userId))).length > 0) throw refuse('domain_rule_violated', 'user_already_linked', ['userId']);
  if ((await activeLinks(ctx, eq(personUserLink.personId, input.personId))).length > 0) throw refuse('domain_rule_violated', 'person_already_linked', ['personId']);
  const id = newId();
  const reason = input.reason?.trim() || null;
  await ctx.tx.insert(personUserLink).values({
    id, organizationId: ctx.organization.id, personId: input.personId, hostUserId: input.userId, linkedBy: actor, linkedAt: ctx.clock.now(), reason,
  });
  await recordAuditEvent(ctx, { action: 'access.person_user_link.created', subject: { kind: personUserLinkKind, id, personId: input.personId }, reason: reason ?? undefined });
  await publish(ctx, personUserLinked, { subject: { kind: personUserLinkKind, id }, data: { personId: input.personId } });
  accessChanged(ctx);
  return (await views(ctx, await activeLinks(ctx, eq(personUserLink.id, id))))[0]!;
}

/** Ends a link (the demo persona switcher passes its own reason). */
export async function removeLink(ctx: CommandContext, row: typeof personUserLink.$inferSelect, reason: string | null): Promise<void> {
  const actor = actingUserId(ctx) ?? 'unknown';
  const now = ctx.clock.now();
  await ctx.tx.update(personUserLink).set({ unlinkedAt: now, unlinkedBy: actor, version: sql`${personUserLink.version} + 1` }).where(eq(personUserLink.id, row.id));
  await recordAuditEvent(ctx, {
    action: 'access.person_user_link.ended',
    subject: { kind: personUserLinkKind, id: row.id, personId: row.personId },
    reason: reason ?? undefined,
    changes: [{ table: personUserLink, id: row.id, fields: [{ column: personUserLink.unlinkedAt, from: null, to: now }] }],
  });
  accessChanged(ctx);
}

/** Links a Host User Huvela has seen to a Person; never oneself, never by e-mail. */
export const linkPerson = defineCommand('access.linkPerson', async (ctx, input: { userId: string; personId: Id; reason?: string | null }): Promise<LinkView> => {
  requireManage(ctx);
  return insertLink(ctx, input);
});

/** Ends a link. Send the version last read. */
export const unlinkPerson = defineCommand('access.unlinkPerson', async (ctx, input: { id: Id; reason?: string | null }): Promise<void> => {
  requireManage(ctx);
  const [row] = await ctx.tx.select().from(personUserLink)
    .where(and(eq(personUserLink.organizationId, ctx.organization.id), eq(personUserLink.id, input.id), isNull(personUserLink.unlinkedAt)))
    .for('update');
  if (!row) throw notFound('person_user_link');
  ctx.expectVersion(row.version);
  await removeLink(ctx, row, input.reason?.trim() || null);
});

/** The links in force, oldest first. */
export const listLinks = defineQuery('access.links', async (ctx, _input: Record<string, never>): Promise<LinkView[]> => {
  requireView(ctx);
  return views(ctx, await activeLinks(ctx));
});

/** The link in force of a user, if any (the persona switcher replaces it). */
export async function linkOfUser(ctx: OperationContext, userId: string) {
  const [row] = await ctx.tx.select().from(personUserLink)
    .where(and(eq(personUserLink.organizationId, ctx.organization.id), eq(personUserLink.hostUserId, userId), isNull(personUserLink.unlinkedAt)));
  return row ?? null;
}

/** The link in force of a Person, if any. */
export async function linkOfPerson(ctx: OperationContext, personId: Id) {
  const [row] = await ctx.tx.select().from(personUserLink)
    .where(and(eq(personUserLink.organizationId, ctx.organization.id), eq(personUserLink.personId, personId), isNull(personUserLink.unlinkedAt)));
  return row ?? null;
}

async function seenUsers(ctx: OperationContext): Promise<SeenUserView[]> {
  const now = ctx.clock.now();
  const rows = await ctx.tx.select({
    user: accessSeenUser,
    link: { id: personUserLink.id, personId: personUserLink.personId, version: personUserLink.version, linkedAt: personUserLink.linkedAt, reason: personUserLink.reason },
    grants: sql<number>`(select count(*)::int from ${accessGrant} where ${accessGrant.organizationId} = ${accessSeenUser.organizationId} and ${accessGrant.hostUserId} = ${accessSeenUser.hostUserId} and (${accessGrant.endedAt} is null or ${accessGrant.endedAt} > ${now}) and (${accessGrant.endsAt} is null or ${accessGrant.endsAt} > ${now}))`,
  })
    .from(accessSeenUser)
    .leftJoin(personUserLink, and(eq(personUserLink.organizationId, accessSeenUser.organizationId), eq(personUserLink.hostUserId, accessSeenUser.hostUserId), isNull(personUserLink.unlinkedAt)))
    .where(eq(accessSeenUser.organizationId, ctx.organization.id))
    .orderBy(asc(accessSeenUser.name), asc(accessSeenUser.hostUserId));
  const names = await personNames(ctx, rows.flatMap(row => (row.link ? [row.link.personId] : [])));
  return rows.map(({ user, link, grants }) => ({
    userId: user.hostUserId,
    name: user.name,
    email: user.email,
    firstSeenAt: user.firstSeenAt,
    lastSeenAt: user.lastSeenAt,
    personId: link?.personId ?? null,
    personName: link ? names.get(link.personId) ?? null : null,
    grants,
    link: link ? { id: link.id, version: link.version, linkedAt: link.linkedAt, reason: link.reason } : null,
  }));
}

/** The Host Users Huvela has seen sign in, by name, with their link and how many Grants they hold. */
export const listSeenUsers = defineQuery('access.seenUsers', async (ctx, _input: Record<string, never>): Promise<SeenUserView[]> => {
  requireView(ctx);
  return seenUsers(ctx);
});

/** What the users list takes: words of the name, e-mail or linked Person, linked or not, with Grants or not, the page. */
export interface UserSearch {
  readonly q?: string | null;
  /** Either or both (none: every user). */
  readonly linked?: readonly ('linked' | 'not_linked')[] | null;
  readonly grants?: readonly ('with' | 'without')[] | null;
  readonly page?: number | null;
  readonly pageSize?: number | null;
}

/** One page of the Host Users Huvela has seen sign in, by name, with their link and Grants, searched and filtered. */
export const searchUsers = defineQuery('access.searchUsers', async (ctx, input: UserSearch): Promise<ListPage<SeenUserView>> => {
  requireView(ctx);
  const words = searchWords(input.q);
  const linked = input.linked ?? [];
  const grants = input.grants ?? [];
  const users = (await seenUsers(ctx)).filter(user =>
    (linked.length === 0 || linked.includes(user.link ? 'linked' : 'not_linked'))
    && (grants.length === 0 || grants.includes(user.grants > 0 ? 'with' : 'without'))
    && matchesWords(words, user.name, user.email, user.personName));
  return pageOf(users, input);
});

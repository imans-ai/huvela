/**
 * The persona switcher of a demo Organization. The demo story's personas are fictional Host Users, each linked to a
 * Person and holding Grants from the default profiles. Switching links the signed-in Host User to
 * the persona's Person and gives them copies of the persona's Grants, through the same audited
 * paths as every link and Grant; the copies of an earlier switch are ended first. For Huvela
 * requests the persona's suggested Host Role bounds which Permissions the user can exercise.
 *
 * A persona that was never linked to a Person (the external processor's contact) is taken the same
 * way, without a link: the signed-in user then acts linked to no Person, with the persona's Grants
 * only. Every switch and every return records an `access.persona.*` audit event about the persona's
 * Seen User, which is how such a persona is shown as the one in use.
 *
 * On any other Organization the switcher does not exist (`not_found`).
 */
import type { PermissionCode } from '@imans/app-kit';
import { and, desc, eq, like, sql } from 'drizzle-orm';
import { auditTrail, exemptFromAudit, recordAuditEvent } from '../audit';
import { type CommandContext, type Context, type OperationContext, defineCommand, defineContribution, defineQuery, demoEnabled } from '../http';
import type { Id } from '../ids';
import { isDemoOrganization } from '../seeding';
import { accessChanged, accessContext, actingUserId, recordSeenUser } from './context';
import { notFound, noPermission } from './errors';
import { areaFactsOf, closeGrant, grantsInForceOf, insertGrant } from './grants';
import { accessSeenUserKind } from './kinds';
import { insertLink, linkOfPerson, linkOfUser, personNames, removeLink } from './links';
import { ADMINISTRATOR_KEY } from './domain/profiles';
import { currentVersion, profileByKey } from './profiles';
import { accessProfileVersion, accessSeenUser, personUserLink } from './schema';

/** The Host User ids of the demo personas: `demo-persona:<key>`. */
export const PERSONA_USER_PREFIX = 'demo-persona:';
const SWITCH_PERMISSION = 'huvela.demo.switch';
const DEFAULT_PERSONA = 'administrator';

/** The reason every link and Grant of a switch carries, which marks them as the switcher's. */
const reasonOf = (key: string) => `Persona da demonstração: ${key}`;

// The story's personas use the standalone suggested Roles separately from their Access Profiles.
const suggestedRoleByPersona = new Map<string, string>([
  ['administrator', 'owner'],
  ['hr_generalist', 'editor'],
  ['payroll_analyst', 'editor'],
  ['payroll_approver', 'admin'],
  ['manager', 'viewer'],
  ['employee', 'viewer'],
  ['processor', 'viewer'],
]);
let suggestedRoles: Readonly<Record<string, readonly PermissionCode[]>> = {};

/** The composition root supplies the manifest permission ceiling for each demo persona. */
export function registerPersonaPermissionCeiling(roles: typeof suggestedRoles): void {
  suggestedRoles = roles;
}

export interface PersonaChoice {
  readonly key: string;
  readonly userId: string;
  readonly name: string;
  readonly personId: Id | null;
  readonly personName: string | null;
  /** Whether the signed-in user is acting as this persona right now. */
  readonly current: boolean;
}

/** The Person a persona user was last linked to (the switcher moves the link, not the persona). */
async function personaPerson(ctx: OperationContext, userId: string): Promise<Id | null> {
  const [row] = await ctx.tx.select({ personId: personUserLink.personId }).from(personUserLink)
    .where(and(eq(personUserLink.organizationId, ctx.organization.id), eq(personUserLink.hostUserId, userId)))
    .orderBy(desc(personUserLink.linkedAt), desc(personUserLink.id))
    .limit(1);
  return row?.personId ?? null;
}

async function lastChoice(ctx: OperationContext, actor: string) {
  // The switcher's events name no Person, so a scope that admits no Person loses none of them.
  const { items } = await auditTrail(ctx, { actorId: actor, action: 'access.persona.', limit: 1 }, async () => sql`false`);
  return items[0];
}

/** The Seen User of the persona the user took last and has not left since, from the audit trail. */
async function lastTaken(ctx: OperationContext, actor: string): Promise<Id | null> {
  const last = await lastChoice(ctx, actor);
  return last?.action === 'access.persona.taken' ? last.subjectId : null;
}

function linkedPersonaKey(reason: string | null | undefined): string | null {
  return reason?.startsWith(reasonOf('')) ? reason.slice(reasonOf('').length) : null;
}

async function selectedPersonaKey(ctx: OperationContext): Promise<string | null> {
  if (!demoEnabled() || ctx.actor.kind !== 'user' || !(await isDemoOrganization(ctx))) return null;
  const own = await linkOfUser(ctx, ctx.actor.userId);
  let key = linkedPersonaKey(own?.reason);
  if (!own) {
    // An unlinked persona (the processor) is tracked in the audit trail, not a Person-user Link.
    const taken = await lastTaken(ctx, ctx.actor.userId);
    if (!taken) return null;
    const [user] = await ctx.tx.select({ hostUserId: accessSeenUser.hostUserId }).from(accessSeenUser)
      .where(and(eq(accessSeenUser.organizationId, ctx.organization.id), eq(accessSeenUser.id, taken)));
    if (user?.hostUserId.startsWith(PERSONA_USER_PREFIX) && !(await personaPerson(ctx, user.hostUserId))) {
      key = user.hostUserId.slice(PERSONA_USER_PREFIX.length);
    }
  }
  return key;
}

/** A demo persona has a different approval identity despite sharing the same Host login. */
export async function selectedDemoPersonaUser(ctx: OperationContext): Promise<string | null> {
  const key = await selectedPersonaKey(ctx);
  return key !== null && suggestedRoleByPersona.has(key) ? `${PERSONA_USER_PREFIX}${key}` : null;
}

const personaPermissions = defineContribution('access.demoPersonaPermissions', async (ctx): Promise<PermissionCode[] | null> => {
  if (!ctx.can(SWITCH_PERMISSION)) return null;
  const key = await selectedPersonaKey(ctx);
  if (key === null) return null;
  // Unknown personas grant no permissions; switching must never elevate a non-owner Host User.
  const role = suggestedRoleByPersona.get(key);
  return (role ? suggestedRoles[role] ?? [] : []).filter(permission => ctx.can(permission));
});

/** The same effective permissions used by the route wrapper and the Shell; null uses the Host. */
export const demoPersonaPermissions = defineQuery('access.demoPersonaPermissions', async (ctx, _input: Record<string, never>) => ({
  permissions: await personaPermissions.of(ctx),
}));

/** The personas to switch to; none on an Organization that is not a demo. */
export const personaChoices = defineQuery('access.personas', async (ctx, _input: Record<string, never>): Promise<PersonaChoice[]> => {
  if (!demoEnabled() || !(await isDemoOrganization(ctx))) return [];
  const users = await ctx.tx.select().from(accessSeenUser)
    .where(and(eq(accessSeenUser.organizationId, ctx.organization.id), like(accessSeenUser.hostUserId, `${PERSONA_USER_PREFIX}%`)));
  const choices = [];
  for (const user of users) choices.push({ user, personId: await personaPerson(ctx, user.hostUserId) });
  const names = await personNames(ctx, choices.flatMap(choice => (choice.personId ? [choice.personId] : [])));
  const actor = actingUserId(ctx);
  const own = actor === null ? null : await linkOfUser(ctx, actor);
  const actingAs = linkedPersonaKey(own?.reason);
  // A persona with no Person leaves no link behind: the user acts as them while unlinked since taking them.
  const taken = actor === null || own ? null : await lastTaken(ctx, actor);
  return choices.map(({ user, personId }) => ({
    key: user.hostUserId.slice(PERSONA_USER_PREFIX.length),
    userId: user.hostUserId,
    name: user.name,
    personId,
    personName: personId ? names.get(personId) ?? null : null,
    current: actingAs === user.hostUserId.slice(PERSONA_USER_PREFIX.length) || (personId === null && taken === user.id),
  }));
});

/** The link and Grants an earlier switch left in force for the signed-in user. */
async function earlierSwitch(ctx: OperationContext, actor: string) {
  const grants = (await grantsInForceOf(ctx, [actor])).filter(grant => grant.reason.startsWith(reasonOf('')));
  const link = await linkOfUser(ctx, actor);
  return { grants, link };
}

async function endEarlierSwitch(ctx: CommandContext, actor: string): Promise<void> {
  const { grants, link } = await earlierSwitch(ctx, actor);
  for (const grant of grants) await closeGrant(ctx, { id: grant.id, reason: 'Persona da demonstração trocada' });
  if (link) await removeLink(ctx, link, 'Persona da demonstração trocada');
}

async function lockPersonaChoices(ctx: CommandContext): Promise<void> {
  // A switch moves a Person-user Link, so different Host Users can also contend for it.
  await ctx.tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${`huvela.access.persona:${ctx.organization.id}`}, 0))`);
}

async function canDefault(ctx: OperationContext): Promise<boolean> {
  return ctx.actor.kind === 'user' && await isDemoOrganization(ctx)
    && !(await linkOfUser(ctx, ctx.actor.userId)) && !(await lastChoice(ctx, ctx.actor.userId));
}

const needsDefaultPersona = defineQuery('access.needsDefaultPersona', ctx => canDefault(ctx));

const takeDefaultPersona = defineCommand('access.takeDefaultPersona', async (ctx, _input: Record<string, never>) => {
  await lockPersonaChoices(ctx);
  // Recheck under the same lock as switch and leave, in case another request made a choice.
  if (await canDefault(ctx)) {
    const personId = await personaPerson(ctx, `${PERSONA_USER_PREFIX}${DEFAULT_PERSONA}`);
    if (personId) {
      await takePersona(ctx, DEFAULT_PERSONA);
      return;
    }
  }
  exemptFromAudit(ctx, { reason: 'no default demo persona to take' });
});

/** After story load, initialize a first-time demo visitor through the audited switch. */
export async function ensureDefaultPersona(ctx: Context): Promise<void> {
  if (!demoEnabled() || ctx.actor.kind !== 'user' || !ctx.can(SWITCH_PERMISSION)) return;
  if (await needsDefaultPersona(ctx, {})) await takeDefaultPersona(ctx, {});
}

/**
 * Acts as a demo persona: the signed-in Host User is linked to the persona's Person, if the persona
 * has one, and given the persona's Grants in force. Only on a demo Organization.
 */
export const switchPersona = defineCommand('access.switchPersona', async (ctx, input: { key: string }): Promise<PersonaChoice> => {
  if (!demoEnabled() || !(await isDemoOrganization(ctx))) throw notFound('persona');
  await lockPersonaChoices(ctx);
  return takePersona(ctx, input.key);
});

async function takePersona(ctx: CommandContext, key: string): Promise<PersonaChoice> {
  if (ctx.actor.kind !== 'user' || !ctx.can(SWITCH_PERMISSION)) throw noPermission(SWITCH_PERMISSION);
  const actor = ctx.actor.userId;
  const userId = `${PERSONA_USER_PREFIX}${key}`;
  const [persona] = await ctx.tx.select().from(accessSeenUser)
    .where(and(eq(accessSeenUser.organizationId, ctx.organization.id), eq(accessSeenUser.hostUserId, userId)));
  if (!persona) throw notFound('persona');
  const personId = await personaPerson(ctx, userId);
  await accessContext(ctx);
  accessChanged(ctx);
  await endEarlierSwitch(ctx, actor);
  const reason = reasonOf(key);
  if (personId) {
    const holder = await linkOfPerson(ctx, personId);
    if (holder) await removeLink(ctx, holder, 'Persona da demonstração trocada');
    await insertLink(ctx, { userId: actor, personId, reason, toSelf: true, storyPerson: true });
  }
  await recordAuditEvent(ctx, { action: 'access.persona.taken', subject: { kind: accessSeenUserKind, id: persona.id }, reason });
  // Re-taking the demo Administrator issues a fresh copy of its reference Grant, including
  // reference defaults shipped since the story was loaded. Other Grants stay version-pinned.
  const administrator = key === DEFAULT_PERSONA ? await profileByKey(ctx, ADMINISTRATOR_KEY) : null;
  const administratorVersion = administrator && await currentVersion(ctx, administrator);
  const administratorVersions = administrator
    ? await ctx.tx.select({ id: accessProfileVersion.id }).from(accessProfileVersion)
        .where(and(eq(accessProfileVersion.organizationId, ctx.organization.id), eq(accessProfileVersion.profileId, administrator.id)))
    : [];
  for (const grant of await grantsInForceOf(ctx, [userId])) {
    const version = administratorVersion && administratorVersions.some(row => row.id === grant.profileVersionId) ? administratorVersion : null;
    await insertGrant(ctx, {
      userId: actor,
      profileVersionId: version?.id ?? grant.profileVersionId,
      kind: grant.kind,
      legalEntityIds: grant.legalEntityIds,
      unitIds: grant.unitIds,
      justification: grant.justification,
      startsAt: ctx.clock.now(),
      endsAt: grant.endsAt,
      reason,
      constraints: grant.constraints,
      toSelf: true,
      area: areaFactsOf(grant),
    });
  }
  const names = await personNames(ctx, personId ? [personId] : []);
  return { key, userId, name: persona.name, personId, personName: personId ? names.get(personId) ?? null : null, current: true };
}

/**
 * Stops acting as a persona: the switch's link and Grants are ended and the signed-in user is
 * themselves again. Only on a demo Organization. Leaving when no persona is taken (a second tab
 * already left) is a no-op: nothing changes and nothing is recorded.
 */
export const leavePersona = defineCommand('access.leavePersona', async (ctx, _input: Record<string, never>): Promise<void> => {
  if (!demoEnabled() || !(await isDemoOrganization(ctx))) throw notFound('persona');
  if (ctx.actor.kind !== 'user' || !ctx.can(SWITCH_PERMISSION)) throw noPermission(SWITCH_PERMISSION);
  const actor = ctx.actor.userId;
  await lockPersonaChoices(ctx);
  const { grants, link } = await earlierSwitch(ctx, actor);
  // A persona linked to no Person leaves no link or Grant: only the audit trail says it is taken.
  const acting = grants.length > 0
    || link?.reason?.startsWith(reasonOf('')) === true
    || (await lastTaken(ctx, actor)) !== null;
  if (!acting) {
    exemptFromAudit(ctx, { reason: 'no demo persona to leave' });
    return;
  }
  await accessContext(ctx);
  accessChanged(ctx);
  await endEarlierSwitch(ctx, actor);
  const self = await seenSelf(ctx, actor);
  await recordAuditEvent(ctx, { action: 'access.persona.left', subject: { kind: accessSeenUserKind, id: self } });
});

/** The signed-in user's Seen User, recorded now if building the access context did not. */
async function seenSelf(ctx: CommandContext, actor: string): Promise<Id> {
  const find = async () => (await ctx.tx.select({ id: accessSeenUser.id }).from(accessSeenUser)
    .where(and(eq(accessSeenUser.organizationId, ctx.organization.id), eq(accessSeenUser.hostUserId, actor))))[0]?.id;
  const found = await find();
  if (found) return found;
  await recordSeenUser(ctx, { hostUserId: actor, name: ctx.actor.kind === 'user' ? ctx.actor.name : actor, email: null });
  const recorded = await find();
  if (!recorded) throw new TypeError('The signed-in user could not be recorded as seen');
  return recorded;
}

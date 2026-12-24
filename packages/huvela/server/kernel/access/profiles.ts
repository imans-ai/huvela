/**
 * Access Profiles (ADR 0008): named bundles of capability codes and Data Classes, versioned. A
 * new version changes what later Grants give; a Grant keeps the version it was made with.
 *
 * A version may also declare Designated Reviewer constraints, which every Grant of it takes. A new
 * version keeps the current version's constraints unless it says otherwise (`null` removes them).
 *
 * A version may carry Aggregate Entitlements (ADR 0161): capabilities its Grants give only as
 * aggregates over their population, never as rows. A new version keeps the current ones unless it
 * lists others.
 *
 * A customer's own profile has a name and a description, changed with its next version, and can be
 * duplicated as a new profile of their own or retired. A retired profile gives no new Grant and
 * takes no new version; it is retired only once no Grant of it is in force or scheduled, so a
 * retirement never takes access away from anyone. A default profile is reference data: its name and
 * description are copy, and it is never retired.
 */
import { and, asc, desc, eq, gt, isNull, or, sql } from 'drizzle-orm';
import type { DataClass } from '../../db/schema/columns';
import { recordAuditEvent } from '../audit';
import { type CommandContext, type OperationContext, defineCommand, defineQuery } from '../http';
import { type Id, newId } from '../ids';
import type { Instant } from '../time';
import { type ProfileConstraints, constraintsProblem, normalisedConstraints, sameConstraints } from './domain/constraints';
import { type DefaultProfile, profileProblem } from './domain/profiles';
import { notFound, noPermission, refuse } from './errors';
import { accessProfileKind } from './kinds';
import { accessGrant, accessProfile, accessProfileVersion } from './schema';

export interface ProfileVersionView {
  readonly id: Id;
  readonly number: number;
  readonly capabilities: readonly string[];
  readonly dataClasses: readonly DataClass[];
  /** Capabilities its Grants give only as aggregates, never as rows. */
  readonly aggregateEntitlements: readonly string[];
  /** The constraints every Grant of this version takes; null: none. */
  readonly constraints: ProfileConstraints | null;
  readonly note: string | null;
  readonly createdAt: Instant;
}

/** Whether a profile still gives Grants. */
export const PROFILE_STATES = ['in_force', 'retired'] as const;
export type ProfileState = (typeof PROFILE_STATES)[number];

export interface ProfileView {
  readonly id: Id;
  readonly key: string;
  /** The copy key of a default profile's name. */
  readonly labelKey: string | null;
  /** A customer's profile's name. */
  readonly name: string | null;
  /** A customer's profile's description; a default profile's is copy (`<labelKey>_description`). */
  readonly description: string | null;
  readonly isDefault: boolean;
  readonly state: ProfileState;
  readonly retiredAt: Instant | null;
  /** The number of the current version, also the version to send when changing it. */
  readonly version: number;
  readonly current: ProfileVersionView;
  /** Grants of this profile in force now, any version. */
  readonly grantsInForce: number;
}

export interface ProfileDetail extends ProfileView {
  /** Every version, newest first. */
  readonly versions: readonly ProfileVersionView[];
}

export interface ProfileInput {
  readonly capabilities: readonly string[];
  readonly dataClasses: readonly DataClass[];
  /** Aggregate Entitlements of every Grant of the profile. A new version keeps the current ones when absent. */
  readonly aggregateEntitlements?: readonly string[];
  readonly note?: string | null;
  /** Designated Reviewer constraints for every Grant of the profile. A new version keeps the current ones when absent; null removes them. */
  readonly constraints?: ProfileConstraints | null;
  /** What a customer's profile is for. A new version keeps the current one when absent; a default profile takes none. */
  readonly description?: string | null;
}

type ProfileRow = typeof accessProfile.$inferSelect;
type VersionRow = typeof accessProfileVersion.$inferSelect;

/** Commands of the Settings screens require the Host's `huvela.access.manage`, whoever calls them. */
export function requireManage(ctx: OperationContext): void {
  if (!ctx.can('huvela.access.manage')) throw noPermission('huvela.access.manage');
}

/** Reading the Settings screens requires `huvela.access.view` (or `.manage`). */
export function requireView(ctx: OperationContext): void {
  if (!ctx.can('huvela.access.view') && !ctx.can('huvela.access.manage')) throw noPermission('huvela.access.view');
}

const versionView = (row: VersionRow): ProfileVersionView => ({
  id: row.id,
  number: row.number,
  capabilities: row.capabilities,
  dataClasses: row.dataClasses,
  aggregateEntitlements: row.aggregateEntitlements ?? [],
  constraints: row.constraints,
  note: row.note,
  createdAt: row.createdAt,
});

const unique = <T>(items: readonly T[]) => [...new Set(items)];
const text = (value: string | null | undefined) => value?.trim() || null;

/** The field a refused profile version marks on the form. */
const PROBLEM_FIELDS: Readonly<Record<NonNullable<ReturnType<typeof profileProblem>>, readonly string[]>> = {
  no_capability: ['capabilities'],
  capability_code: ['capabilities'],
  entitlement_code: ['aggregateEntitlements'],
  administrator_classes: ['dataClasses'],
};

function checked(key: string, input: ProfileInput): ProfileInput & { aggregateEntitlements: readonly string[]; constraints: ProfileConstraints | null } {
  const value = {
    capabilities: unique(input.capabilities.map(code => code.trim())),
    dataClasses: unique(input.dataClasses),
    aggregateEntitlements: unique((input.aggregateEntitlements ?? []).map(code => code.trim())),
    note: input.note?.trim() || null,
    constraints: normalisedConstraints(input.constraints),
  };
  const problem = profileProblem({ key, ...value });
  if (problem) throw refuse(problem === 'administrator_classes' ? 'domain_rule_violated' : 'invalid_input', problem, PROBLEM_FIELDS[problem]);
  const constraint = constraintsProblem(value.constraints);
  if (constraint) throw refuse('invalid_input', constraint, ['constraints', 'maxDuration', 'months']);
  return value;
}

async function findProfile(ctx: OperationContext, id: Id, options: { lock?: boolean } = {}): Promise<ProfileRow> {
  const query = ctx.tx.select().from(accessProfile).where(and(eq(accessProfile.organizationId, ctx.organization.id), eq(accessProfile.id, id)));
  const [row] = await (options.lock ? query.for('update') : query);
  if (!row) throw notFound('access_profile');
  return row;
}

/** The current version of a profile. */
export async function currentVersion(ctx: OperationContext, profile: ProfileRow): Promise<VersionRow> {
  const [row] = await ctx.tx.select().from(accessProfileVersion)
    .where(and(eq(accessProfileVersion.organizationId, ctx.organization.id), eq(accessProfileVersion.profileId, profile.id), eq(accessProfileVersion.number, profile.version)));
  return row!;
}

async function insertVersion(ctx: CommandContext, profileId: Id, number: number, input: ProfileInput): Promise<VersionRow> {
  const [row] = await ctx.tx.insert(accessProfileVersion).values({
    id: newId(),
    organizationId: ctx.organization.id,
    profileId,
    number,
    capabilities: input.capabilities,
    dataClasses: input.dataClasses,
    aggregateEntitlements: input.aggregateEntitlements && input.aggregateEntitlements.length > 0 ? input.aggregateEntitlements : null,
    constraints: normalisedConstraints(input.constraints),
    note: input.note ?? null,
    createdBy: ctx.actor.kind === 'user' ? ctx.actor.userId : null,
  }).returning();
  return row!;
}

async function view(ctx: OperationContext, row: ProfileRow): Promise<ProfileView> {
  const now = ctx.clock.now();
  const [count] = await ctx.tx.select({ count: sql<number>`count(*)::int` }).from(accessGrant)
    .innerJoin(accessProfileVersion, and(eq(accessProfileVersion.organizationId, accessGrant.organizationId), eq(accessProfileVersion.id, accessGrant.profileVersionId)))
    .where(and(
      eq(accessGrant.organizationId, ctx.organization.id),
      eq(accessProfileVersion.profileId, row.id),
      sql`${accessGrant.startsAt} <= ${now}`,
      or(isNull(accessGrant.endsAt), gt(accessGrant.endsAt, now)),
      or(isNull(accessGrant.endedAt), gt(accessGrant.endedAt, now)),
    ));
  return {
    id: row.id,
    key: row.key,
    labelKey: row.labelKey,
    name: row.name,
    description: row.description,
    isDefault: row.labelKey !== null,
    state: row.retiredAt === null ? 'in_force' : 'retired',
    retiredAt: row.retiredAt,
    version: row.version,
    current: versionView(await currentVersion(ctx, row)),
    grantsInForce: count?.count ?? 0,
  };
}

/**
 * Inserts a default profile (reference defaults only; no Permission is asked). A profile already
 * holding the key is left alone, so the demo seed may ask for the defaults it needs.
 */
export async function insertDefaultProfile(ctx: CommandContext, profile: DefaultProfile & { labelKey?: string }): Promise<void> {
  if (await profileByKey(ctx, profile.key)) return;
  const id = newId();
  const labelKey = profile.labelKey ?? `huvela.access.profiles.defaults.${profile.key}`;
  await ctx.tx.insert(accessProfile).values({ id, organizationId: ctx.organization.id, key: profile.key, labelKey });
  await insertVersion(ctx, id, 1, checked(profile.key, {
    capabilities: profile.capabilities,
    dataClasses: profile.dataClasses,
    aggregateEntitlements: profile.aggregateEntitlements ?? [],
    constraints: profile.constraints ?? null,
  }));
  await recordAuditEvent(ctx, { action: 'access.profile.created', subject: { kind: accessProfileKind, id } });
}

/**
 * Adds to a default profile, as its next version, the capabilities and classes it lacks, and the
 * constraints it declares when the current version has none (reference defaults only; no Permission
 * is asked), and takes away the capabilities `withdraw` names (a changed default: the recruiter
 * loses the people capabilities). Nothing changes when it already carries them all and holds none
 * to withdraw; a customer's other changes to the profile are kept. Returns whether the profile
 * exists.
 */
export async function extendDefaultProfile(ctx: CommandContext, key: string, additions: Omit<DefaultProfile, 'key'> & { readonly withdraw?: readonly string[] }): Promise<boolean> {
  const found = await profileByKey(ctx, key);
  if (!found) return false;
  const row = await findProfile(ctx, found.id, { lock: true });
  const current = await currentVersion(ctx, row);
  const withdrawn = new Set(additions.withdraw ?? []);
  const kept = current.capabilities.filter(code => !withdrawn.has(code));
  const capabilities = additions.capabilities.filter(code => !kept.includes(code) && !withdrawn.has(code));
  const dataClasses = additions.dataClasses.filter(item => !current.dataClasses.includes(item));
  const held = current.aggregateEntitlements ?? [];
  const entitlements = (additions.aggregateEntitlements ?? []).filter(code => !held.includes(code));
  const constraints = current.constraints ?? normalisedConstraints(additions.constraints);
  const removes = kept.length !== current.capabilities.length;
  if (!removes && capabilities.length === 0 && dataClasses.length === 0 && entitlements.length === 0 && sameConstraints(constraints, current.constraints)) return true;
  const values = checked(row.key, {
    capabilities: [...kept, ...capabilities],
    dataClasses: [...current.dataClasses, ...dataClasses],
    aggregateEntitlements: [...held, ...entitlements],
    constraints,
  });
  const number = row.version + 1;
  await insertVersion(ctx, row.id, number, values);
  await ctx.tx.update(accessProfile).set({ version: number }).where(eq(accessProfile.id, row.id));
  await recordAuditEvent(ctx, {
    action: 'access.profile.versioned',
    subject: { kind: accessProfileKind, id: row.id },
    changes: [{ table: accessProfile, id: row.id, fields: [{ column: accessProfile.version, from: row.version, to: number }] }],
  });
  return true;
}

/** A profile by its key (`administrator`), or null. */
export async function profileByKey(ctx: OperationContext, key: string): Promise<ProfileRow | null> {
  const [row] = await ctx.tx.select().from(accessProfile).where(and(eq(accessProfile.organizationId, ctx.organization.id), eq(accessProfile.key, key)));
  return row ?? null;
}

/** Creates a customer's own Access Profile with its first version. */
export const createProfile = defineCommand('access.createProfile', async (ctx, input: ProfileInput & { name: string }): Promise<ProfileView> => {
  requireManage(ctx);
  const name = input.name.trim();
  if (name === '') throw refuse('invalid_input', 'required', ['name']);
  return insertCustomProfile(ctx, name, input);
});

/** Inserts a profile of the customer's own with its first version (the commands and the demo; no Permission is asked). */
export async function insertCustomProfile(ctx: CommandContext, name: string, input: ProfileInput): Promise<ProfileView> {
  const id = newId();
  const values = checked(id, input);
  const [row] = await ctx.tx.insert(accessProfile).values({ id, organizationId: ctx.organization.id, key: id, name, description: text(input.description) }).returning();
  await insertVersion(ctx, id, 1, values);
  await recordAuditEvent(ctx, { action: 'access.profile.created', subject: { kind: accessProfileKind, id } });
  return view(ctx, row!);
}

/**
 * Creates a profile of the customer's own from the current version of another (a default profile or
 * one of theirs, retired or not): its capabilities, Data Classes, Aggregate Entitlements,
 * constraints and description, under a new name.
 */
export const duplicateProfile = defineCommand('access.duplicateProfile', async (ctx, input: { id: Id; name: string }): Promise<ProfileView> => {
  requireManage(ctx);
  const name = input.name.trim();
  if (name === '') throw refuse('invalid_input', 'required', ['name']);
  const source = await findProfile(ctx, input.id);
  const current = await currentVersion(ctx, source);
  return insertCustomProfile(ctx, name, {
    capabilities: current.capabilities,
    dataClasses: current.dataClasses,
    aggregateEntitlements: current.aggregateEntitlements ?? [],
    constraints: current.constraints,
    description: source.description,
    note: null,
  });
});

/** Grants of a profile, any version, not yet ended or expired (in force or scheduled). */
async function grantsNotOver(ctx: OperationContext, profileId: Id): Promise<number> {
  const now = ctx.clock.now();
  const [count] = await ctx.tx.select({ count: sql<number>`count(*)::int` }).from(accessGrant)
    .innerJoin(accessProfileVersion, and(eq(accessProfileVersion.organizationId, accessGrant.organizationId), eq(accessProfileVersion.id, accessGrant.profileVersionId)))
    .where(and(
      eq(accessGrant.organizationId, ctx.organization.id),
      eq(accessProfileVersion.profileId, profileId),
      or(isNull(accessGrant.endsAt), gt(accessGrant.endsAt, now)),
      or(isNull(accessGrant.endedAt), gt(accessGrant.endedAt, now)),
    ));
  return count?.count ?? 0;
}

/**
 * Retires a customer's own profile (send the version last read): it gives no new Grant and takes no
 * new version. Refused for a default profile (`reference_retire`) and while a Grant of it is in
 * force or scheduled (`profile_in_use`, with `count`): end those first.
 */
export const retireProfile = defineCommand('access.retireProfile', async (ctx, input: { id: Id }): Promise<ProfileView> => {
  requireManage(ctx);
  const row = await findProfile(ctx, input.id, { lock: true });
  ctx.expectVersion(row.version);
  if (row.labelKey !== null) throw refuse('domain_rule_violated', 'reference_retire');
  if (row.retiredAt !== null) throw refuse('domain_rule_violated', 'profile_retired');
  return writeRetirement(ctx, row);
});

/**
 * Retires a profile of the customer's own, with its audit event, once no Grant of it is in force or
 * scheduled (the command and the demo; no Permission is asked).
 */
export async function writeRetirement(ctx: CommandContext, row: ProfileRow): Promise<ProfileView> {
  const open = await grantsNotOver(ctx, row.id);
  if (open > 0) throw refuse('domain_rule_violated', 'profile_in_use', null, { count: String(open) });
  const now = ctx.clock.now();
  const [updated] = await ctx.tx.update(accessProfile)
    .set({ retiredAt: now, retiredBy: ctx.actor.kind === 'user' ? ctx.actor.userId : null })
    .where(eq(accessProfile.id, row.id))
    .returning();
  await recordAuditEvent(ctx, {
    action: 'access.profile.retired',
    subject: { kind: accessProfileKind, id: row.id },
    changes: [{ table: accessProfile, id: row.id, fields: [{ column: accessProfile.retiredAt, from: null, to: now }] }],
  });
  return view(ctx, updated!);
}

/** Refuses a change to a retired profile, or a Grant of one. */
export function refuseRetired(row: { retiredAt: Instant | null }, field: readonly string[] | null = null): void {
  if (row.retiredAt !== null) throw refuse('domain_rule_violated', 'profile_retired', field);
}

/**
 * Makes the next version of a profile, the one later Grants give; Grants already given keep theirs.
 * Send the version last read. The administrator profile never carries clinical health or
 * whistleblowing identity. A customer's own profile may change its name and description with it
 * (absent: kept); a default profile takes neither (`reference_basics`), and a retired profile
 * takes no version (`profile_retired`).
 */
export const createProfileVersion = defineCommand('access.createProfileVersion', async (ctx, input: ProfileInput & { profileId: Id; name?: string }): Promise<ProfileView> => {
  requireManage(ctx);
  const row = await findProfile(ctx, input.profileId, { lock: true });
  ctx.expectVersion(row.version);
  refuseRetired(row);
  const isDefault = row.labelKey !== null;
  if (isDefault && (input.name !== undefined || input.description !== undefined)) throw refuse('invalid_input', 'reference_basics', ['name']);
  const name = input.name === undefined ? row.name : input.name.trim();
  if (!isDefault && !name) throw refuse('invalid_input', 'required', ['name']);
  const description = input.description === undefined ? row.description : text(input.description);
  const current = await currentVersion(ctx, row);
  const values = checked(row.key, {
    ...input,
    aggregateEntitlements: input.aggregateEntitlements ?? current.aggregateEntitlements ?? [],
    constraints: input.constraints === undefined ? current.constraints : input.constraints,
  });
  const same = (a: readonly string[], b: readonly string[]) => a.length === b.length && a.every(item => b.includes(item));
  const unchanged = same(current.capabilities, values.capabilities)
    && same(current.dataClasses, values.dataClasses)
    && same(current.aggregateEntitlements ?? [], values.aggregateEntitlements)
    && sameConstraints(current.constraints, values.constraints)
    && name === row.name
    && description === row.description;
  if (unchanged) {
    throw refuse('domain_rule_violated', 'nothing_changed');
  }
  const number = row.version + 1;
  await insertVersion(ctx, row.id, number, values);
  const [updated] = await ctx.tx.update(accessProfile).set({ version: number, name, description }).where(eq(accessProfile.id, row.id)).returning();
  await recordAuditEvent(ctx, {
    action: 'access.profile.versioned',
    subject: { kind: accessProfileKind, id: row.id },
    reason: values.note ?? undefined,
    changes: [{
      table: accessProfile,
      id: row.id,
      fields: [
        { column: accessProfile.version, from: row.version, to: number },
        ...(name === row.name ? [] : [{ column: accessProfile.name, from: row.name, to: name }]),
        ...(description === row.description ? [] : [{ column: accessProfile.description, from: row.description, to: description }]),
      ],
    }],
  });
  return view(ctx, updated!);
});

/** Every Access Profile, defaults first, with its current version. */
export const listProfiles = defineQuery('access.profiles', async (ctx, _input: Record<string, never>): Promise<ProfileView[]> => {
  requireView(ctx);
  const rows = await ctx.tx.select().from(accessProfile).where(eq(accessProfile.organizationId, ctx.organization.id))
    .orderBy(asc(sql`${accessProfile.labelKey} is null`), asc(accessProfile.createdAt), asc(accessProfile.id));
  const views: ProfileView[] = [];
  for (const row of rows) views.push(await view(ctx, row));
  return views;
});

/** One Access Profile with every version. */
export const getProfile = defineQuery('access.profile', async (ctx, input: { id: Id }): Promise<ProfileDetail> => {
  requireView(ctx);
  const row = await findProfile(ctx, input.id);
  const versions = await ctx.tx.select().from(accessProfileVersion)
    .where(and(eq(accessProfileVersion.organizationId, ctx.organization.id), eq(accessProfileVersion.profileId, row.id)))
    .orderBy(desc(accessProfileVersion.number));
  return { ...(await view(ctx, row)), versions: versions.map(versionView) };
});

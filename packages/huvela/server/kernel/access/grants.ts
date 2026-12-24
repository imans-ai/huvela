/**
 * Grants (ADR 0008): an Access Profile version given to a Host User over a population, with
 * validity, a reason and a kind. A Grant is ended, never changed.
 *
 * Hidden here: the ban on granting yourself access by any path but break-glass and the first
 * administrator claim; the justification a Grant spanning Legal Entities records; break-glass
 * limits (short, with a reason, never clinical health or whistleblowing identity); the first-Grant
 * claim working once per Organization.
 *
 * Designated Reviewer constraints (`domain/constraints.ts`): a Grant takes its profile version's
 * constraints and the command's together; one with a maximum duration needs an end within it
 * (twelve months at most) and its expiry is warned through the scheduler, the warning cancelled
 * when the Grant is ended early.
 */
import { type SQL, and, asc, desc, eq, gt, ilike, inArray, isNotNull, isNull, lte, or, sql } from 'drizzle-orm';
import { Duration } from '../quantities';
import { recordAuditEvent } from '../audit';
import { type CommandContext, type OperationContext, defineCommand, defineQuery } from '../http';
import { type Id, newId } from '../ids';
import { publish } from '../outbox';
import { cancel, schedule } from '../scheduler';
import { listLegalEntities } from '../structure';
import { Instant, LocalDate, TimeZone } from '../time';
import { accessChanged, accessContext, actingUserId, recordSeenUser } from './context';
import { type ConstraintRefusal, type GrantConstraints, durationProblem, effectiveConstraints, expiryWarningOn } from './domain/constraints';
import { ADMINISTRATOR_KEY } from './domain/profiles';
import { BREAK_GLASS_EXCLUDED, breakGlassExcludes } from './domain/rules';
import { notFound, noPermission, refuse } from './errors';
import { breakGlassOpened, grantCreated, grantEnded } from './events';
import { accessGrantKind, accessToday } from './kinds';
import { currentVersion, profileByKey, refuseRetired, requireManage, requireView } from './profiles';
import { type GrantKind, type PopulationRef, accessGrant, accessProfile, accessProfileVersion, accessSeenUser } from './schema';
import { designatedReviewerExpiring } from './work';

/** The states a Grant is in at a moment. */
export const GRANT_STATES = ['scheduled', 'in_force', 'expired', 'ended'] as const;
export type GrantState = (typeof GRANT_STATES)[number];

/** Break-glass is short (ADR 0008): four hours unless asked otherwise, never more than eight. */
export const BREAK_GLASS_HOURS = { default: 4, max: 8 } as const;

export interface GrantView {
  readonly id: Id;
  readonly userId: string;
  readonly userName: string | null;
  readonly profile: { readonly id: Id; readonly key: string; readonly labelKey: string | null; readonly name: string | null; readonly version: number };
  readonly kind: GrantKind;
  /** null: every Legal Entity. */
  readonly legalEntityIds: readonly Id[] | null;
  /** null: every unit. */
  readonly unitIds: readonly Id[] | null;
  readonly justification: string | null;
  readonly startsAt: Instant;
  readonly endsAt: Instant | null;
  readonly reason: string;
  readonly grantedBy: string;
  readonly endedAt: Instant | null;
  readonly endReason: string | null;
  readonly state: GrantState;
  /** The Designated Reviewer constraints it carries (its profile's and its own); null: none. */
  readonly constraints: GrantConstraints | null;
  /** The Aggregate Entitlements its profile version carries: aggregates over its population, never rows. */
  readonly aggregateEntitlements: readonly string[];
  readonly version: number;
  /**
   * For a Grant issued by an area command: the area and the one record of it the Grant is bound to;
   * the launching actor is `grantedBy`. null: given in Settings.
   */
  readonly issuedBy: GrantIssuer | null;
  /** The population kind of an area Grant (`compensation.review_assignment`), within its Legal Entities; null: none. */
  readonly populationKind: string | null;
}

/** The area that issued a Grant and the record it is bound to. */
export interface GrantIssuer {
  /** The issuing area's module folder (`compensation`). */
  readonly area: string;
  readonly resource: { readonly kind: string; readonly id: Id };
}

export interface GrantInput {
  /** The Host User given the Grant: one Huvela has seen sign in. */
  readonly userId: string;
  readonly profileId: Id;
  /** Default `standard`; a `temporary` Grant needs an end. */
  readonly kind?: 'standard' | 'temporary';
  /** null or absent: every Legal Entity. */
  readonly legalEntityIds?: readonly Id[] | null;
  /** null or absent: every unit (with descendants). */
  readonly unitIds?: readonly Id[] | null;
  /** Required when the Grant spans more than one Legal Entity. */
  readonly justification?: string | null;
  /** First day in force; default today. */
  readonly from?: LocalDate | null;
  /** Last day in force; null: open-ended. */
  readonly until?: LocalDate | null;
  readonly reason: string;
  /**
   * Designated Reviewer constraints for this Grant, besides the ones its profile declares: a
   * maximum duration, the holder's own line left out, an Acceptance of a Policy Document first.
   */
  readonly constraints?: GrantConstraints | null;
}

export interface GrantFilter {
  /** Default `current`: in force and scheduled. */
  readonly state?: GrantState | 'current' | 'all';
  readonly userId?: string;
  readonly profileId?: Id;
  readonly kind?: GrantKind;
}

/**
 * The Grants list's search: what `listGrants` filters by, and the text a viewer typed, with paging.
 * The copy of a default profile's name is the client's, so the client names the profiles whose
 * name, as the viewer reads it, matches the text (`profileMatches`).
 */
export interface GrantSearch {
  /** Matched against the holder's name, e-mail and id and a customer's profile's name. */
  readonly q?: string;
  /** Profiles whose shown name matches `q`: their Grants match too. */
  readonly profileMatches?: readonly Id[];
  /** Default `current`: in force and scheduled. */
  readonly state?: GrantState | 'current' | 'all';
  /** One holder's Grants. */
  readonly userId?: string;
  readonly profileId?: Id;
  readonly kind?: GrantKind;
  /** Grants whose population reaches this Legal Entity: those over every Legal Entity included. */
  readonly legalEntityId?: Id;
  /** From 1; default 1. */
  readonly page?: number;
  /** Default 25, at most 100. */
  readonly pageSize?: number;
}

export interface GrantPage {
  readonly items: readonly GrantView[];
  /** Every Grant the search matches, on every page. */
  readonly total: number;
  readonly page: number;
  readonly pageSize: number;
}

/** One Grant as its read-only detail shows it: the list's view with who gave it, when, and the names of its population. */
export interface GrantDetail extends GrantView {
  readonly grantedByName: string | null;
  /** When the Grant was given (its period may start earlier or later). */
  readonly grantedAt: Instant;
  readonly endedBy: string | null;
  readonly endedByName: string | null;
  /** The Legal Entities it is limited to, with their names; null: every Legal Entity. */
  readonly legalEntities: readonly { readonly id: Id; readonly name: string }[] | null;
}

export const GRANT_PAGE_SIZE = { default: 25, max: 100 } as const;

const UTC = TimeZone.utc;

function stateOf(row: { startsAt: Instant; endsAt: Instant | null; endedAt: Instant | null }, now: Instant): GrantState {
  if (row.endedAt !== null && row.endedAt <= now) return 'ended';
  if (row.endsAt !== null && row.endsAt <= now) return 'expired';
  return row.startsAt > now ? 'scheduled' : 'in_force';
}

function grantSelection() {
  return {
    grant: accessGrant,
    profileId: accessProfile.id,
    profileKey: accessProfile.key,
    profileLabelKey: accessProfile.labelKey,
    profileName: accessProfile.name,
    profileVersion: accessProfileVersion.number,
    aggregateEntitlements: accessProfileVersion.aggregateEntitlements,
    userName: accessSeenUser.name,
  };
}

function grantQuery(ctx: OperationContext) {
  return ctx.tx.select(grantSelection()).from(accessGrant)
    .innerJoin(accessProfileVersion, and(eq(accessProfileVersion.organizationId, accessGrant.organizationId), eq(accessProfileVersion.id, accessGrant.profileVersionId)))
    .innerJoin(accessProfile, and(eq(accessProfile.organizationId, accessProfileVersion.organizationId), eq(accessProfile.id, accessProfileVersion.profileId)))
    .leftJoin(accessSeenUser, and(eq(accessSeenUser.organizationId, accessGrant.organizationId), eq(accessSeenUser.hostUserId, accessGrant.hostUserId)));
}

interface GrantRow {
  readonly grant: typeof accessGrant.$inferSelect;
  readonly profileId: Id;
  readonly profileKey: string;
  readonly profileLabelKey: string | null;
  readonly profileName: string | null;
  readonly profileVersion: number;
  readonly aggregateEntitlements: readonly string[] | null;
  readonly userName: string | null;
}

function grantView(row: GrantRow, now: Instant): GrantView {
  const grant = row.grant;
  return {
    id: grant.id,
    userId: grant.hostUserId,
    userName: row.userName,
    profile: { id: row.profileId, key: row.profileKey, labelKey: row.profileLabelKey, name: row.profileName, version: row.profileVersion },
    kind: grant.kind,
    legalEntityIds: grant.legalEntityIds,
    unitIds: grant.unitIds,
    justification: grant.justification,
    startsAt: grant.startsAt,
    endsAt: grant.endsAt,
    reason: grant.reason,
    grantedBy: grant.grantedBy,
    endedAt: grant.endedAt,
    endReason: grant.endReason,
    state: stateOf(grant, now),
    constraints: grant.constraints,
    aggregateEntitlements: row.aggregateEntitlements ?? [],
    version: grant.version,
    issuedBy: issuerOf(grant),
    populationKind: grant.populationKind,
  };
}

/** The area and record of an area Grant's row; null for any other Grant. */
export function issuerOf(grant: Pick<typeof accessGrant.$inferSelect, 'issuedBy' | 'resourceKind' | 'resourceId'>): GrantIssuer | null {
  if (grant.issuedBy === null || grant.resourceKind === null || grant.resourceId === null) return null;
  return { area: grant.issuedBy, resource: { kind: grant.resourceKind, id: grant.resourceId } };
}

async function loadGrant(ctx: OperationContext, id: Id): Promise<GrantView> {
  const [row] = await grantQuery(ctx).where(and(eq(accessGrant.organizationId, ctx.organization.id), eq(accessGrant.id, id)));
  if (!row) throw notFound('access_grant');
  return grantView(row, ctx.clock.now());
}

function requireUser(ctx: OperationContext): string {
  const userId = actingUserId(ctx);
  if (userId === null) throw noPermission('huvela.access.manage');
  return userId;
}

async function requireSeen(ctx: OperationContext, userId: string): Promise<void> {
  const [found] = await ctx.tx.select({ id: accessSeenUser.id }).from(accessSeenUser)
    .where(and(eq(accessSeenUser.organizationId, ctx.organization.id), eq(accessSeenUser.hostUserId, userId)));
  if (!found) throw refuse('invalid_input', 'unknown_user', ['userId']);
}

const text = (value: string | null | undefined) => value?.trim() || null;

/** The Legal Entities named, checked, and whether the population spans more than one. */
async function partition(ctx: CommandContext, legalEntityIds: readonly Id[] | null): Promise<{ ids: readonly Id[] | null; spans: boolean }> {
  const entities = await listLegalEntities(ctx, { includeInactive: true });
  if (legalEntityIds === null) return { ids: null, spans: entities.length > 1 };
  const ids = [...new Set(legalEntityIds)];
  if (ids.length === 0 || ids.some(id => !entities.some(entity => entity.id === id))) throw refuse('invalid_input', 'unknown_legal_entity', ['legalEntityIds']);
  return { ids, spans: ids.length > 1 };
}

export interface NewGrant {
  readonly userId: string;
  readonly profileVersionId: Id;
  readonly kind: GrantKind;
  readonly legalEntityIds: readonly Id[] | null;
  readonly unitIds: readonly Id[] | null;
  readonly justification: string | null;
  readonly startsAt: Instant;
  readonly endsAt: Instant | null;
  readonly reason: string;
  /** Constraints of this Grant besides its profile version's. */
  readonly constraints?: GrantConstraints | null;
  /** Only break-glass, the first administrator claim and the demo persona switcher grant to the actor. */
  readonly toSelf?: boolean;
  /** An area Grant's population kind, issuing area and record; absent: a Grant over Legal Entities and units. */
  readonly area?: AreaGrantFacts | null;
}

/** What an area Grant's row carries beyond any Grant's. */
export interface AreaGrantFacts {
  readonly populationKind: string;
  readonly populationRef: PopulationRef;
  readonly issuedBy: string;
  readonly resourceKind: string;
  readonly resourceId: Id;
}

/** The area facts of a Grant's row, to copy them (the persona switcher); null for any other Grant. */
export function areaFactsOf(row: typeof accessGrant.$inferSelect): AreaGrantFacts | null {
  if (row.populationKind === null || row.populationRef === null || row.issuedBy === null || row.resourceKind === null || row.resourceId === null) return null;
  return { populationKind: row.populationKind, populationRef: row.populationRef, issuedBy: row.issuedBy, resourceKind: row.resourceKind, resourceId: row.resourceId };
}

/** Who ends or issues a Grant for a command that decided it: the acting user, a machine principal, or the system. */
export function operatorOf(ctx: OperationContext): string {
  return actingUserId(ctx) ?? (ctx.actor.kind === 'machine' ? ctx.actor.principalId : 'system');
}

/** The field a constraint refusal marks on the grant form. */
const CONSTRAINT_FIELDS: Readonly<Record<ConstraintRefusal, readonly string[]>> = {
  max_duration_months: ['constraints', 'maxDuration', 'months'],
  acceptance_policy_required: ['constraints', 'requiresAcceptance', 'policy'],
  acceptance_policy_conflict: ['constraints', 'requiresAcceptance', 'policy'],
  max_duration_until_required: ['until'],
  grant_too_long: ['until'],
};

function refuseConstraint(rule: ConstraintRefusal, months?: number): never {
  const code = rule === 'grant_too_long' ? 'domain_rule_violated' : 'invalid_input';
  throw refuse(code, rule, CONSTRAINT_FIELDS[rule], months === undefined ? {} : { months: String(months) });
}

/** The constraints a new Grant carries and the days it runs, checked against its maximum duration. */
async function constrained(ctx: CommandContext, grant: NewGrant): Promise<{ constraints: GrantConstraints | null; warnOn: LocalDate | null }> {
  const [version] = await ctx.tx.select({ constraints: accessProfileVersion.constraints }).from(accessProfileVersion)
    .where(and(eq(accessProfileVersion.organizationId, ctx.organization.id), eq(accessProfileVersion.id, grant.profileVersionId)));
  const merged = effectiveConstraints(version?.constraints ?? null, grant.constraints ?? null);
  if ('refused' in merged) refuseConstraint(merged.refused);
  const constraints = merged.constraints;
  const from = Instant.inZone(grant.startsAt, UTC).date;
  const until = grant.endsAt === null ? null : Instant.inZone(Instant.minus(grant.endsAt, Duration.of({ seconds: 1 })), UTC).date;
  const problem = durationProblem(constraints, { from, until });
  if (problem) refuseConstraint(problem, constraints?.maxDuration?.months);
  return { constraints, warnOn: grant.kind === 'break_glass' ? null : expiryWarningOn(constraints, { from, until }) };
}

/**
 * Writes a Grant with its audit event and event; every path that grants goes through here. An area
 * Grant (`area`) is given by the operator of the area's command, a job's included; any other needs
 * a signed-in user.
 */
export async function insertGrant(ctx: CommandContext, grant: NewGrant, action = 'access.grant.created'): Promise<GrantView> {
  const area = grant.area ?? null;
  const actor = area === null ? requireUser(ctx) : operatorOf(ctx);
  if (grant.userId === actor && !grant.toSelf) throw refuse('domain_rule_violated', 'self_grant', ['userId']);
  // The actor is signed in now: a Grant to themself never waits for them to be seen.
  if (grant.userId === actor && ctx.actor.kind === 'user') await recordSeenUser(ctx, { hostUserId: actor, name: ctx.actor.name, email: null });
  await requireSeen(ctx, grant.userId);
  const reason = text(grant.reason);
  if (reason === null) throw refuse('invalid_input', 'required', ['reason']);
  const scope = await partition(ctx, grant.legalEntityIds);
  const justification = text(grant.justification);
  // An area Grant's population is the area's assignment: it spans entities only as far as that does.
  if (scope.spans && justification === null && area === null) throw refuse('invalid_input', 'justification_required', ['justification']);
  const unitIds = grant.unitIds === null ? null : [...new Set(grant.unitIds)];
  if (unitIds !== null && unitIds.length === 0) throw refuse('invalid_input', 'unknown_unit', ['unitIds']);
  const { constraints, warnOn } = await constrained(ctx, grant);
  const id = newId();
  await ctx.tx.insert(accessGrant).values({
    id,
    organizationId: ctx.organization.id,
    hostUserId: grant.userId,
    profileVersionId: grant.profileVersionId,
    kind: grant.kind,
    legalEntityIds: scope.ids,
    unitIds,
    justification,
    startsAt: grant.startsAt,
    endsAt: grant.endsAt,
    reason,
    grantedBy: actor,
    constraints,
    ...(area === null
      ? {}
      : { populationKind: area.populationKind, populationRef: area.populationRef, issuedBy: area.issuedBy, resourceKind: area.resourceKind, resourceId: area.resourceId }),
  });
  if (warnOn !== null) {
    await schedule(ctx, designatedReviewerExpiring, { subject: { kind: accessGrantKind, id }, key: id, due: Instant.startOfDay(warnOn, UTC), payload: { grantId: id } });
  }
  await recordAuditEvent(ctx, {
    action,
    subject: { kind: accessGrantKind, id },
    reason,
    // An area Grant's audit event names the issuing area and its record; the actor is the event's own.
    ...(area === null
      ? {}
      : {
          changes: [{
            table: accessGrant,
            id,
            fields: [
              { column: accessGrant.issuedBy, to: area.issuedBy },
              { column: accessGrant.resourceKind, to: area.resourceKind },
              { column: accessGrant.resourceId, to: area.resourceId },
              { column: accessGrant.populationKind, to: area.populationKind },
            ],
          }],
        }),
  });
  await publish(ctx, grantCreated, { subject: { kind: accessGrantKind, id }, data: { grantId: id, hostUserId: grant.userId, kind: grant.kind } });
  accessChanged(ctx);
  return loadGrant(ctx, id);
}

async function profileVersionId(ctx: OperationContext, profileId: Id): Promise<Id> {
  const [profile] = await ctx.tx.select().from(accessProfile).where(and(eq(accessProfile.organizationId, ctx.organization.id), eq(accessProfile.id, profileId)));
  if (!profile) throw refuse('invalid_input', 'unknown_profile', ['profileId']);
  refuseRetired(profile, ['profileId']);
  return (await currentVersion(ctx, profile)).id;
}

/** The instants a Grant runs between, from its first and last days (UTC days, as authority is evaluated). */
export function periodOf(ctx: OperationContext, from: LocalDate | null | undefined, until: LocalDate | null | undefined): { startsAt: Instant; endsAt: Instant | null } {
  const first = from ?? accessToday(ctx);
  if (until && until < first) throw refuse('invalid_input', 'until_before_from', ['until']);
  return { startsAt: Instant.startOfDay(first, UTC), endsAt: until ? Instant.startOfDay(LocalDate.addDays(until, 1), UTC) : null };
}

/**
 * Gives a Host User an Access Profile (its current version) over a population, from a day to an
 * optional day, with a reason. Never to oneself: that is break-glass. The profile's constraints
 * and `constraints` apply together: a maximum duration refuses a Grant without an end or longer
 * (`grant_too_long`), and a profile asking an Acceptance needs the policy named
 * (`acceptance_policy_required`).
 */
export const grantAccess = defineCommand('access.grant', async (ctx, input: GrantInput): Promise<GrantView> => {
  requireManage(ctx);
  const kind = input.kind ?? 'standard';
  if (kind === 'temporary' && !input.until) throw refuse('invalid_input', 'until_required', ['until']);
  return insertGrant(ctx, {
    userId: input.userId,
    profileVersionId: await profileVersionId(ctx, input.profileId),
    kind,
    legalEntityIds: input.legalEntityIds ?? null,
    unitIds: input.unitIds ?? null,
    justification: input.justification ?? null,
    ...periodOf(ctx, input.from, input.until),
    reason: input.reason,
    constraints: input.constraints ?? null,
  });
});

/** Writes the end of a Grant now, with its audit event and event. Every path that ends one goes through here. */
export async function writeEnd(ctx: CommandContext, row: typeof accessGrant.$inferSelect, endedBy: string, reason: string | null): Promise<void> {
  const now = ctx.clock.now();
  await ctx.tx.update(accessGrant)
    .set({ endedAt: now, endedBy, endReason: reason, version: sql`${accessGrant.version} + 1` })
    .where(eq(accessGrant.id, row.id));
  // A Grant ended early is no longer about to expire.
  await cancel(ctx, designatedReviewerExpiring, { key: row.id });
  await recordAuditEvent(ctx, {
    action: 'access.grant.ended',
    subject: { kind: accessGrantKind, id: row.id },
    reason: reason ?? undefined,
    changes: [{ table: accessGrant, id: row.id, fields: [{ column: accessGrant.endedAt, from: null, to: now }] }],
  });
  const issuer = issuerOf(row);
  await publish(ctx, grantEnded, {
    subject: { kind: accessGrantKind, id: row.id },
    data: {
      grantId: row.id,
      hostUserId: row.hostUserId,
      // The issuing area is told when its Grant is ended by anyone, an administrator included.
      ...(issuer === null ? {} : { issuedBy: { area: issuer.area, resourceKind: issuer.resource.kind, resourceId: issuer.resource.id } }),
    },
  });
  accessChanged(ctx);
}

/**
 * Ends a Grant now, with its audit event and event. `manage`: whether ending another user's Grant
 * needs the Permission (the demo seed ends its own story's Grant without one).
 */
export async function closeGrant(ctx: CommandContext, input: { id: Id; reason?: string | null }, options: { manage: boolean } = { manage: true }): Promise<GrantView> {
  const [row] = await ctx.tx.select().from(accessGrant)
    .where(and(eq(accessGrant.organizationId, ctx.organization.id), eq(accessGrant.id, input.id)))
    .for('update');
  if (!row) throw notFound('access_grant');
  const actor = requireUser(ctx);
  // Anyone may end their own Grant (closing a break-glass early); ending another's needs the Permission.
  if (row.hostUserId !== actor && options.manage) requireManage(ctx);
  ctx.expectVersion(row.version);
  const state = stateOf(row, ctx.clock.now());
  if (state === 'ended' || state === 'expired') throw refuse('domain_rule_violated', 'already_ended');
  await writeEnd(ctx, row, actor, text(input.reason));
  return loadGrant(ctx, row.id);
}

/**
 * Ends now every Grant of one Host User that is in force or scheduled, inside the caller's
 * transaction (Huvela's own Grants end synchronously when a hiring is cancelled or an
 * offboarding reaches its cut-off). Each Grant gets its audit event with the reason and the
 * `grantEnded` event. The calling command has decided that the user's access ends: no Permission
 * is asked here, and a job may call it. Grants already ended or expired are left as they are.
 * Returns the Grants it ended.
 */
export async function endGrantsOf(ctx: CommandContext, input: { userId: string; reason: string }): Promise<GrantView[]> {
  const reason = text(input.reason);
  if (reason === null) throw refuse('invalid_input', 'required', ['reason']);
  const now = ctx.clock.now();
  const rows = await ctx.tx.select().from(accessGrant)
    .where(and(
      eq(accessGrant.organizationId, ctx.organization.id),
      eq(accessGrant.hostUserId, input.userId),
      or(isNull(accessGrant.endedAt), gt(accessGrant.endedAt, now)),
      or(isNull(accessGrant.endsAt), gt(accessGrant.endsAt, now)),
    ))
    .orderBy(asc(accessGrant.startsAt), asc(accessGrant.id))
    .for('update');
  const endedBy = operatorOf(ctx);
  const ended: GrantView[] = [];
  for (const row of rows) {
    await writeEnd(ctx, row, endedBy, reason);
    ended.push(await loadGrant(ctx, row.id));
  }
  return ended;
}

/** Ends a Grant now; it gives nothing from this instant. Send the version last read. */
export const endGrant = defineCommand('access.endGrant', async (ctx, input: { id: Id; reason?: string | null }): Promise<GrantView> =>
  closeGrant(ctx, input),
);

/**
 * Break-glass (ADR 0008): a short Grant the actor gives themself, with a reason, over the
 * population asked (default every Legal Entity) and the profile asked (default the administrator
 * profile); reviewers are told through the event it publishes. It never reaches clinical health,
 * whistleblowing identity or talent, whatever the profile carries; when the profile holds any of
 * them (or a code break-glass never carries), a second audit event says what was withheld.
 */
export const openBreakGlass = defineCommand('access.openBreakGlass', async (ctx, input: { reason: string; profileId?: Id | null; legalEntityIds?: readonly Id[] | null; hours?: number | null }): Promise<GrantView> => {
  if (!ctx.can('huvela.access.break_glass')) throw noPermission('huvela.access.break_glass');
  const actor = requireUser(ctx);
  await accessContext(ctx);
  const reason = text(input.reason);
  if (reason === null || reason.length < 10) throw refuse('invalid_input', 'break_glass_reason', ['reason']);
  const hours = input.hours ?? BREAK_GLASS_HOURS.default;
  if (!Number.isInteger(hours) || hours < 1 || hours > BREAK_GLASS_HOURS.max) throw refuse('invalid_input', 'break_glass_hours', ['hours'], { max: String(BREAK_GLASS_HOURS.max) });
  let profileId = input.profileId ?? null;
  if (profileId === null) {
    const administrator = await profileByKey(ctx, ADMINISTRATOR_KEY);
    if (!administrator) throw notFound('access_profile');
    profileId = administrator.id;
  }
  const now = ctx.clock.now();
  const endsAt = Instant.plus(now, Duration.of({ hours }));
  const versionId = await profileVersionId(ctx, profileId);
  const grant = await insertGrant(ctx, {
    userId: actor,
    profileVersionId: versionId,
    kind: 'break_glass',
    legalEntityIds: input.legalEntityIds ?? null,
    unitIds: null,
    justification: reason,
    startsAt: now,
    endsAt,
    reason,
    toSelf: true,
  }, 'access.break_glass.opened');
  await recordWithheld(ctx, grant.id, versionId);
  await publish(ctx, breakGlassOpened, { subject: { kind: accessGrantKind, id: grant.id }, data: { grantId: grant.id, hostUserId: actor, endsAt } });
  return grant;
});

/**
 * The audit event of what a break-glass Grant's profile holds and the Grant never carries
 * (`BREAK_GLASS_EXCLUDED`, `breakGlassExcludes`): asking for `talent` under break-glass gives
 * nothing, and the asking is on the record. Nothing withheld, no event.
 */
async function recordWithheld(ctx: CommandContext, grantId: Id, versionId: Id): Promise<void> {
  const [version] = await ctx.tx.select({ capabilities: accessProfileVersion.capabilities, dataClasses: accessProfileVersion.dataClasses }).from(accessProfileVersion)
    .where(and(eq(accessProfileVersion.organizationId, ctx.organization.id), eq(accessProfileVersion.id, versionId)));
  if (!version) return;
  const withheld = [
    ...version.dataClasses.filter(item => BREAK_GLASS_EXCLUDED.includes(item)),
    ...version.capabilities.filter(item => breakGlassExcludes(item)),
  ];
  if (withheld.length === 0) return;
  await recordAuditEvent(ctx, {
    action: 'access.break_glass.narrowed',
    subject: { kind: accessGrantKind, id: grantId },
    reason: `Break-glass never carries: ${withheld.join(', ')}`,
  });
}

/**
 * The first Grant (ADR 0008): on an Organization that has never had a Grant, a user holding
 * `huvela.access.manage` gives themself the administrator profile over everyone. It works once.
 */
export const claimAdministrator = defineCommand('access.claimAdministrator', async (ctx, _input: Record<string, never>): Promise<GrantView> => {
  requireManage(ctx);
  const actor = requireUser(ctx);
  await ctx.tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${`huvela.access.claim:${ctx.organization.id}`}, 0))`);
  if (await hasAnyGrant(ctx)) throw refuse('domain_rule_violated', 'already_claimed');
  await accessContext(ctx);
  const administrator = await profileByKey(ctx, ADMINISTRATOR_KEY);
  if (!administrator) throw notFound('access_profile');
  return insertGrant(ctx, {
    userId: actor,
    profileVersionId: (await currentVersion(ctx, administrator)).id,
    kind: 'standard',
    legalEntityIds: null,
    unitIds: null,
    justification: 'First administrator of the Organization',
    startsAt: ctx.clock.now(),
    endsAt: null,
    reason: 'First administrator of the Organization',
    toSelf: true,
  }, 'access.administrator.claimed');
});

/** Whether the Organization has ever had a Grant (the first-run claim is offered until it has). */
export async function hasAnyGrant(ctx: OperationContext): Promise<boolean> {
  const [row] = await ctx.tx.select({ id: accessGrant.id }).from(accessGrant).where(eq(accessGrant.organizationId, ctx.organization.id)).limit(1);
  return row !== undefined;
}

/** Grants, newest first, filtered by state (default: in force and scheduled), user, profile and kind. */
export const listGrants = defineQuery('access.grants', async (ctx, input: GrantFilter): Promise<GrantView[]> => {
  requireView(ctx);
  const now = ctx.clock.now();
  const conditions = [eq(accessGrant.organizationId, ctx.organization.id)];
  if (input.userId) conditions.push(eq(accessGrant.hostUserId, input.userId));
  if (input.profileId) conditions.push(eq(accessProfile.id, input.profileId));
  if (input.kind) conditions.push(eq(accessGrant.kind, input.kind));
  const rows = await grantQuery(ctx).where(and(...conditions)).orderBy(desc(accessGrant.startsAt), asc(accessGrant.id));
  const state = input.state ?? 'current';
  const wanted = (view: GrantView) => {
    if (state === 'all') return true;
    if (state === 'current') return view.state === 'in_force' || view.state === 'scheduled';
    return view.state === state;
  };
  return rows.map(row => grantView(row, now)).filter(wanted);
});

/** The condition of a Grant's state at `now`, in SQL, as `stateOf` decides it. */
function stateCondition(state: GrantState | 'current' | 'all', now: Instant): SQL | undefined {
  const notEnded = or(isNull(accessGrant.endedAt), gt(accessGrant.endedAt, now));
  const notExpired = or(isNull(accessGrant.endsAt), gt(accessGrant.endsAt, now));
  switch (state) {
    case 'all': return undefined;
    case 'current': return and(notEnded, notExpired);
    case 'ended': return and(isNotNull(accessGrant.endedAt), lte(accessGrant.endedAt, now));
    case 'expired': return and(notEnded, isNotNull(accessGrant.endsAt), lte(accessGrant.endsAt, now));
    case 'scheduled': return and(notEnded, notExpired, gt(accessGrant.startsAt, now));
    case 'in_force': return and(notEnded, notExpired, lte(accessGrant.startsAt, now));
  }
}

/** `%` and `_` typed by a viewer are letters, not wildcards. */
const likePattern = (text: string) => `%${text.replace(/[\\%_]/g, char => `\\${char}`)}%`;

function searchConditions(ctx: OperationContext, input: GrantSearch): SQL[] {
  const conditions: (SQL | undefined)[] = [
    eq(accessGrant.organizationId, ctx.organization.id),
    stateCondition(input.state ?? 'current', ctx.clock.now()),
  ];
  if (input.userId) conditions.push(eq(accessGrant.hostUserId, input.userId));
  if (input.profileId) conditions.push(eq(accessProfile.id, input.profileId));
  if (input.kind) conditions.push(eq(accessGrant.kind, input.kind));
  if (input.legalEntityId) {
    conditions.push(sql`(${accessGrant.legalEntityIds} is null or ${accessGrant.legalEntityIds} @> ${JSON.stringify([input.legalEntityId])}::jsonb)`);
  }
  const text = input.q?.trim() ?? '';
  if (text !== '') {
    const pattern = likePattern(text);
    conditions.push(or(
      ilike(accessSeenUser.name, pattern),
      ilike(accessSeenUser.email, pattern),
      ilike(accessGrant.hostUserId, pattern),
      ilike(accessProfile.name, pattern),
      ...(input.profileMatches && input.profileMatches.length > 0 ? [inArray(accessProfile.id, [...input.profileMatches])] : []),
    ));
  }
  return conditions.filter((condition): condition is SQL => condition !== undefined);
}

/**
 * One page of Grants, newest first: searched by holder or profile, filtered by state (default: in
 * force and scheduled), holder, profile, kind and a Legal Entity the population reaches, with the
 * total.
 */
export const searchGrants = defineQuery('access.searchGrants', async (ctx, input: GrantSearch): Promise<GrantPage> => {
  requireView(ctx);
  const pageSize = Math.min(Math.max(1, Math.trunc(input.pageSize ?? GRANT_PAGE_SIZE.default)), GRANT_PAGE_SIZE.max);
  const page = Math.max(1, Math.trunc(input.page ?? 1));
  const where = and(...searchConditions(ctx, input));
  const [count] = await ctx.tx.select({ count: sql<number>`count(*)::int` }).from(accessGrant)
    .innerJoin(accessProfileVersion, and(eq(accessProfileVersion.organizationId, accessGrant.organizationId), eq(accessProfileVersion.id, accessGrant.profileVersionId)))
    .innerJoin(accessProfile, and(eq(accessProfile.organizationId, accessProfileVersion.organizationId), eq(accessProfile.id, accessProfileVersion.profileId)))
    .leftJoin(accessSeenUser, and(eq(accessSeenUser.organizationId, accessGrant.organizationId), eq(accessSeenUser.hostUserId, accessGrant.hostUserId)))
    .where(where);
  const rows = await grantQuery(ctx).where(where)
    .orderBy(desc(accessGrant.startsAt), asc(accessGrant.id))
    .limit(pageSize)
    .offset((page - 1) * pageSize);
  const now = ctx.clock.now();
  return { items: rows.map(row => grantView(row, now)), total: count?.count ?? 0, page, pageSize };
});

/** One Grant with who gave it and when, who ended it, and the names of the Legal Entities it is limited to. */
export const getGrant = defineQuery('access.grant', async (ctx, input: { id: Id }): Promise<GrantDetail> => {
  requireView(ctx);
  const [row] = await grantQuery(ctx).where(and(eq(accessGrant.organizationId, ctx.organization.id), eq(accessGrant.id, input.id)));
  if (!row) throw notFound('access_grant');
  const grant = grantView(row, ctx.clock.now());
  const people = [row.grant.grantedBy, ...(row.grant.endedBy ? [row.grant.endedBy] : [])];
  const seen = await ctx.tx.select({ hostUserId: accessSeenUser.hostUserId, name: accessSeenUser.name }).from(accessSeenUser)
    .where(and(eq(accessSeenUser.organizationId, ctx.organization.id), inArray(accessSeenUser.hostUserId, people)));
  const nameOf = (userId: string | null) => (userId === null ? null : seen.find(user => user.hostUserId === userId)?.name ?? null);
  let legalEntities: GrantDetail['legalEntities'] = null;
  if (grant.legalEntityIds !== null) {
    const entities = await listLegalEntities(ctx, { includeInactive: true });
    legalEntities = grant.legalEntityIds.map(id => ({ id, name: entities.find(entity => entity.id === id)?.displayName ?? '' }));
  }
  return {
    ...grant,
    grantedByName: nameOf(row.grant.grantedBy),
    grantedAt: row.grant.createdAt,
    endedBy: row.grant.endedBy,
    endedByName: nameOf(row.grant.endedBy),
    legalEntities,
  };
});

/** A user's Grants in force or scheduled, for the viewer's own summary. */
export async function currentGrantsOf(ctx: OperationContext, userId: string): Promise<GrantView[]> {
  const now = ctx.clock.now();
  const rows = await grantQuery(ctx).where(and(
    eq(accessGrant.organizationId, ctx.organization.id),
    eq(accessGrant.hostUserId, userId),
    or(isNull(accessGrant.endedAt), gt(accessGrant.endedAt, now)),
    or(isNull(accessGrant.endsAt), gt(accessGrant.endsAt, now)),
  )).orderBy(asc(accessGrant.startsAt));
  return rows.map(row => grantView(row, now));
}

/** Grants of one user in force now (the persona switcher copies them). */
export async function grantsInForceOf(ctx: OperationContext, userIds: readonly string[]): Promise<(typeof accessGrant.$inferSelect)[]> {
  if (userIds.length === 0) return [];
  const now = ctx.clock.now();
  return ctx.tx.select().from(accessGrant).where(and(
    eq(accessGrant.organizationId, ctx.organization.id),
    inArray(accessGrant.hostUserId, [...userIds]),
    lte(accessGrant.startsAt, now),
    or(isNull(accessGrant.endedAt), gt(accessGrant.endedAt, now)),
    or(isNull(accessGrant.endsAt), gt(accessGrant.endsAt, now)),
  ));
}

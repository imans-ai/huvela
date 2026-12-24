/**
 * Grants issued by an area command (ADR 0061, amending ADR 0008). An area that opens work over
 * people for a while (a Compensation Review's planners, a safety committee seat) gives the access
 * that work needs from its own command, in its own transaction, and ends it there when the work
 * ends, instead of asking an administrator for a standing Grant.
 *
 * - `issueAreaGrant(ctx, { holder, profile, population: { kind, ref }, resource: { kind, id },
 *   legalEntityId?, validFrom, validTo?, reason })` gives the holder (a Host User, or the one linked
 *   to a Person) the current version of one of the area's reference Access Profiles over a
 *   population kind the area registered (`registerPopulationKind`), bound to one record of the
 *   area. The operator of the calling command (the launching user, or the job) is recorded as the
 *   grantor. Issuing the same Grant again while it is in force or scheduled changes nothing.
 * - `reissueAreaGrant(ctx, { grantId, holder?, population?, legalEntityId?, validTo?, reason })`:
 *   a reassignment. It ends the Grant now and issues its replacement with the same profile and
 *   record, from today (or the old first day, when it had not started yet).
 * - `endAreaGrants(ctx, { resource, reason })` ends every area Grant bound to a record (the review
 *   closed, the seat ended); `endAreaGrant(ctx, { grantId, reason })` ends one. Both are
 *   idempotent: what already ended stays as it is.
 *
 * Hidden: the issuing area is the owner of the population kind, and it gives only its own
 * reference profiles (`<area>.<snake_case>`), never another module's or a customer's; the holder is
 * never the operator (no path grants oneself access but break-glass, ADR 0008); a temporary Grant
 * when it has an end, standard otherwise; days as access decides them (UTC, `validTo` the first day
 * it no longer gives, ADR 0006); the audit events, naming the area and its record; the
 * `grantEnded` event naming them too, so the area learns when an administrator ended its Grant by
 * hand from Settings, which is allowed (an area Grant is ended like any other there).
 *
 * No Host Permission is asked here: the calling command has its own (the review launch's
 * Grant-only capability) and decided that the access is given or ends.
 */
import { and, asc, eq, gt, isNull, or } from 'drizzle-orm';
import type { CommandContext, OperationContext } from '../http';
import { Id, type SubjectKind } from '../ids';
import { Instant, type LocalDate, TimeZone } from '../time';
import { notFound, refuse } from './errors';
import { type AreaGrantFacts, insertGrant, issuerOf, operatorOf, writeEnd } from './grants';
import { accessToday } from './kinds';
import { populationKindOf } from './population-kinds';
import { currentVersion, profileByKey, refuseRetired } from './profiles';
import { type PopulationRef, accessGrant, accessProfile, accessProfileVersion, personUserLink } from './schema';

/** Whom an area Grant is given to: a Host User, or the Host User linked now to a Person. */
export type AreaGrantHolder = { readonly userId: string } | { readonly personId: Id };

/** A record of the issuing area, by its subject kind (`compensation_review`) and id. */
export interface AreaResource {
  readonly kind: SubjectKind | string;
  readonly id: Id;
}

export interface AreaGrantInput {
  readonly holder: AreaGrantHolder;
  /** The key of one of the issuing area's reference Access Profiles (`compensation.planner`). */
  readonly profile: string;
  /** A population kind the area registered, and what names its members. */
  readonly population: { readonly kind: string; readonly ref: PopulationRef };
  /** The one record of the area the Grant is bound to and ends with. */
  readonly resource: AreaResource;
  /** The Legal Entity the population is limited to (Grants are partitioned by Legal Entity); absent: the population kind alone. */
  readonly legalEntityId?: Id | null;
  /** The first day it gives. */
  readonly validFrom: LocalDate;
  /** The first day it no longer gives; absent or null: until the area ends it. */
  readonly validTo?: LocalDate | null;
  readonly reason: string;
}

export interface AreaGrantChange {
  readonly grantId: Id;
  /** Another holder (the new planner). */
  readonly holder?: AreaGrantHolder;
  /** Another population reference (the new assignment). */
  readonly population?: { readonly kind: string; readonly ref: PopulationRef };
  readonly legalEntityId?: Id | null;
  /** Another end; null: until the area ends it; absent: the replaced Grant's. */
  readonly validTo?: LocalDate | null;
  readonly reason: string;
}

const UTC = TimeZone.utc;
const KIND = /^[a-z][a-z0-9_]*$/;

function reasonOf(reason: string): string {
  const text = reason.trim();
  if (text === '') throw refuse('invalid_input', 'required', ['reason']);
  return text;
}

/** The population kind's owner (the issuing area), with the reference checked. */
function areaOf(population: AreaGrantInput['population']): string {
  const kind = populationKindOf(population.kind);
  if (kind === null) throw refuse('invalid_input', 'unknown_population_kind', ['population', 'kind']);
  const ref: unknown = population.ref;
  const valid = typeof ref === 'object' && ref !== null && !Array.isArray(ref)
    && Object.values(ref).every(value => typeof value === 'string' && value !== '');
  if (!valid) throw refuse('invalid_input', 'population_ref', ['population', 'ref']);
  return kind.owner;
}

function checkResource(resource: AreaResource): void {
  if (!KIND.test(String(resource.kind)) || !Id.is(resource.id)) throw refuse('invalid_input', 'unknown_resource', ['resource']);
}

/** The Host User an area Grant goes to. */
async function holderUser(ctx: OperationContext, holder: AreaGrantHolder): Promise<string> {
  if ('userId' in holder) return holder.userId;
  const [link] = await ctx.tx.select({ hostUserId: personUserLink.hostUserId }).from(personUserLink)
    .where(and(eq(personUserLink.organizationId, ctx.organization.id), eq(personUserLink.personId, holder.personId), isNull(personUserLink.unlinkedAt)));
  if (!link) throw refuse('domain_rule_violated', 'holder_not_linked', ['holder']);
  return link.hostUserId;
}

/** The current version of one of the area's own reference profiles. */
async function areaProfileVersion(ctx: OperationContext, area: string, key: string): Promise<Id> {
  if (!key.startsWith(`${area}.`)) throw refuse('invalid_input', 'area_profile', ['profile'], { area });
  const profile = await profileByKey(ctx, key);
  if (!profile || profile.labelKey === null) throw refuse('invalid_input', 'unknown_profile', ['profile']);
  refuseRetired(profile, ['profile']);
  return (await currentVersion(ctx, profile)).id;
}

/** The instants of the days given. */
function periodOfDays(validFrom: LocalDate, validTo: LocalDate | null): { startsAt: Instant; endsAt: Instant | null } {
  if (validTo !== null && validTo <= validFrom) throw refuse('invalid_input', 'until_before_from', ['validTo']);
  return { startsAt: Instant.startOfDay(validFrom, UTC), endsAt: validTo === null ? null : Instant.startOfDay(validTo, UTC) };
}

const canonicalRef = (ref: PopulationRef) => JSON.stringify(Object.fromEntries(Object.entries(ref).sort(([a], [b]) => a.localeCompare(b))));

/** The area Grants bound to a record that are in force or scheduled, locked, oldest first. */
async function currentOfResource(ctx: CommandContext, resource: AreaResource) {
  const now = ctx.clock.now();
  return ctx.tx.select().from(accessGrant)
    .where(and(
      eq(accessGrant.organizationId, ctx.organization.id),
      eq(accessGrant.resourceKind, String(resource.kind)),
      eq(accessGrant.resourceId, resource.id),
      or(isNull(accessGrant.endedAt), gt(accessGrant.endedAt, now)),
      or(isNull(accessGrant.endsAt), gt(accessGrant.endsAt, now)),
    ))
    .orderBy(asc(accessGrant.startsAt), asc(accessGrant.id))
    .for('update');
}

interface Issue {
  readonly userId: string;
  readonly profileVersionId: Id;
  readonly area: AreaGrantFacts;
  readonly legalEntityId: Id | null;
  readonly startsAt: Instant;
  readonly endsAt: Instant | null;
  readonly reason: string;
}

async function writeIssue(ctx: CommandContext, issue: Issue, action: string): Promise<Id> {
  const grant = await insertGrant(ctx, {
    userId: issue.userId,
    profileVersionId: issue.profileVersionId,
    kind: issue.endsAt === null ? 'standard' : 'temporary',
    legalEntityIds: issue.legalEntityId === null ? null : [issue.legalEntityId],
    unitIds: null,
    justification: null,
    startsAt: issue.startsAt,
    endsAt: issue.endsAt,
    reason: issue.reason,
    area: issue.area,
  }, action);
  return grant.id;
}

async function prepare(ctx: CommandContext, input: AreaGrantInput): Promise<Issue> {
  const reason = reasonOf(input.reason);
  const area = areaOf(input.population);
  checkResource(input.resource);
  return {
    userId: await holderUser(ctx, input.holder),
    profileVersionId: await areaProfileVersion(ctx, area, input.profile),
    area: {
      populationKind: input.population.kind,
      populationRef: { ...input.population.ref },
      issuedBy: area,
      resourceKind: String(input.resource.kind),
      resourceId: input.resource.id,
    },
    legalEntityId: input.legalEntityId ?? null,
    ...periodOfDays(input.validFrom, input.validTo ?? null),
    reason,
  };
}

const sameIssue = (row: typeof accessGrant.$inferSelect, issue: Issue) =>
  row.hostUserId === issue.userId
  && row.profileVersionId === issue.profileVersionId
  && row.populationKind === issue.area.populationKind
  && row.populationRef !== null && canonicalRef(row.populationRef) === canonicalRef(issue.area.populationRef)
  && JSON.stringify(row.legalEntityIds) === JSON.stringify(issue.legalEntityId === null ? null : [issue.legalEntityId])
  && row.startsAt === issue.startsAt
  && row.endsAt === issue.endsAt;

/**
 * Gives a Grant of one of the area's reference profiles over a population kind it registered,
 * bound to one record of the area, inside the caller's command. The same Grant in force or
 * scheduled already: its id, and nothing written.
 */
export async function issueAreaGrant(ctx: CommandContext, input: AreaGrantInput): Promise<{ grantId: Id }> {
  const issue = await prepare(ctx, input);
  const existing = (await currentOfResource(ctx, input.resource)).find(row => sameIssue(row, issue));
  if (existing) return { grantId: existing.id };
  return { grantId: await writeIssue(ctx, issue, 'access.grant.issued') };
}

/** An area Grant's row, locked; `not_found`, or `not_area_grant` for a Grant given in Settings. */
async function areaGrantRow(ctx: CommandContext, grantId: Id) {
  const [row] = await ctx.tx.select().from(accessGrant)
    .where(and(eq(accessGrant.organizationId, ctx.organization.id), eq(accessGrant.id, grantId)))
    .for('update');
  if (!row) throw notFound('access_grant');
  if (issuerOf(row) === null) throw refuse('domain_rule_violated', 'not_area_grant', ['grantId']);
  return row;
}

const current = (row: typeof accessGrant.$inferSelect, now: Instant) =>
  (row.endedAt === null || row.endedAt > now) && (row.endsAt === null || row.endsAt > now);

/**
 * Re-issues an area Grant on a reassignment: ends it now and gives its replacement, with the same
 * profile and record and what changed (holder, population reference, Legal Entity, end), from today
 * or from its first day when it had not started. Nothing changed: the same Grant, nothing written.
 * A Grant already ended or expired is refused (`already_ended`): issue a new one instead.
 */
export async function reissueAreaGrant(ctx: CommandContext, input: AreaGrantChange): Promise<{ grantId: Id }> {
  const reason = reasonOf(input.reason);
  const row = await areaGrantRow(ctx, input.grantId);
  const now = ctx.clock.now();
  if (!current(row, now)) throw refuse('domain_rule_violated', 'already_ended', ['grantId']);
  const [profile] = await ctx.tx.select({ key: accessProfile.key }).from(accessProfileVersion)
    .innerJoin(accessProfile, and(eq(accessProfile.organizationId, accessProfileVersion.organizationId), eq(accessProfile.id, accessProfileVersion.profileId)))
    .where(and(eq(accessProfileVersion.organizationId, ctx.organization.id), eq(accessProfileVersion.id, row.profileVersionId)));
  if (!profile) throw notFound('access_profile');
  const today = accessToday(ctx);
  const startsOn = Instant.inZone(row.startsAt, UTC).date;
  const keptEnd = row.endsAt === null ? null : Instant.inZone(row.endsAt, UTC).date;
  const issue = await prepare(ctx, {
    holder: input.holder ?? { userId: row.hostUserId },
    profile: profile.key,
    population: input.population ?? { kind: row.populationKind!, ref: row.populationRef! },
    resource: { kind: row.resourceKind!, id: row.resourceId! },
    legalEntityId: input.legalEntityId === undefined ? row.legalEntityIds?.[0] ?? null : input.legalEntityId,
    validFrom: startsOn > today ? startsOn : today,
    validTo: input.validTo === undefined ? keptEnd : input.validTo,
    reason,
  });
  const unchanged = row.hostUserId === issue.userId
    && row.populationKind === issue.area.populationKind
    && row.populationRef !== null && canonicalRef(row.populationRef) === canonicalRef(issue.area.populationRef)
    && JSON.stringify(row.legalEntityIds) === JSON.stringify(issue.legalEntityId === null ? null : [issue.legalEntityId])
    && row.endsAt === issue.endsAt;
  if (unchanged) return { grantId: row.id };
  await writeEnd(ctx, row, operatorOf(ctx), reason);
  return { grantId: await writeIssue(ctx, issue, 'access.grant.reissued') };
}

/**
 * Ends now every area Grant bound to a record that is in force or scheduled, inside the caller's
 * transaction (the review closed, the seat ended). Idempotent: none left, nothing written.
 */
export async function endAreaGrants(ctx: CommandContext, input: { resource: AreaResource; reason: string }): Promise<{ ended: readonly Id[] }> {
  const reason = reasonOf(input.reason);
  checkResource(input.resource);
  const operator = operatorOf(ctx);
  const ended: Id[] = [];
  for (const row of await currentOfResource(ctx, input.resource)) {
    await writeEnd(ctx, row, operator, reason);
    ended.push(row.id);
  }
  return { ended };
}

/** Ends one area Grant now, inside the caller's transaction. Idempotent: already ended or expired, nothing written. */
export async function endAreaGrant(ctx: CommandContext, input: { grantId: Id; reason: string }): Promise<{ ended: boolean }> {
  const reason = reasonOf(input.reason);
  const row = await areaGrantRow(ctx, input.grantId);
  if (!current(row, ctx.clock.now())) return { ended: false };
  await writeEnd(ctx, row, operatorOf(ctx), reason);
  return { ended: true };
}

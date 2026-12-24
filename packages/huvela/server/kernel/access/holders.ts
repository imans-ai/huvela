/**
 * What the access module tells the approvals module (ADR 0007, ADR 0008): who holds, now, a Grant
 * of an Access Profile whose population covers every given subject, optionally carrying a Data
 * Class. One Grant must cover all of them by itself (Grants never add up), break-glass Grants never
 * count, and authority is as of now.
 *
 * A subject is a relationship with its Legal Entity, or a Legal Entity alone (a scope taken from a
 * typed fact, such as the destination of a transfer). A Grant limited to units covers only
 * relationships assigned to those units or below, as of today, through the people port.
 *
 * A Grant issued by an area command over its population kind never counts.
 *
 * A Designated Reviewer's Grant counts only once its holder gave the Acceptance it needs, and never
 * covers the holder's own relationships or reporting line.
 */
import { and, eq, gt, isNull, lte, ne, or, sql } from 'drizzle-orm';
import { pgTable, uuid } from 'drizzle-orm/pg-core';
import type { DataClass } from '../../db/schema/columns';
import type { OperationContext } from '../http';
import type { Id } from '../ids';
import { people } from '../people-port';
import type { Instant } from '../time';
import { acceptedPolicy } from './acceptance';
import type { GrantConstraints } from './domain/constraints';
import { accessToday } from './kinds';
import { type GrantKind, accessGrant, accessProfile, accessProfileVersion, accessSeenUser, personUserLink } from './schema';

export interface HolderSubject {
  readonly legalEntityId: Id;
  readonly relationshipId?: Id | null;
}

export interface ProfileHolder {
  readonly userId: string;
  /** The Person linked to the user now, if any. */
  readonly personId: Id | null;
}

/** A one-row stand-in for a relationship id, so the units predicate can be evaluated on it. */
const unitsSubject = pgTable('units_subject', { relationshipId: uuid('relationship_id') });

async function inUnits(ctx: OperationContext, unitIds: readonly Id[], relationshipId: Id): Promise<boolean> {
  const predicate = await people(ctx).inUnitsWhere(ctx, { unitIds, on: accessToday(ctx), column: unitsSubject.relationshipId });
  const result = await ctx.tx.execute(sql`select ${predicate} as inside from (values (${relationshipId}::uuid)) as "units_subject"("relationship_id")`);
  const rows = (Array.isArray(result) ? result : (result as { rows: unknown[] }).rows) as { inside: boolean }[];
  return rows[0]?.inside === true;
}

/** Whether a relationship is one of a Person's own or reports to one of them, as of today. */
async function inOwnLine(ctx: OperationContext, personId: Id, relationshipId: Id): Promise<boolean> {
  const on = accessToday(ctx);
  const own = (await people(ctx).relationshipsOf(ctx, { personId, on })).map(item => item.relationshipId);
  if (own.includes(relationshipId)) return true;
  if (own.length === 0) return false;
  const predicate = await people(ctx).reportingLineWhere(ctx, { managerRelationshipIds: own, on, column: unitsSubject.relationshipId });
  const result = await ctx.tx.execute(sql`select coalesce(${predicate}, false) as inside from (values (${relationshipId}::uuid)) as "units_subject"("relationship_id")`);
  const rows = (Array.isArray(result) ? result : (result as { rows: unknown[] }).rows) as { inside: boolean }[];
  return rows[0]?.inside === true;
}

/** Whether a Grant's constraints let it count for these subjects: its Acceptance given, and none of them in the holder's own line. */
async function constraintsAllow(ctx: OperationContext, constraints: GrantConstraints | null, personId: Id | null, subjects: readonly HolderSubject[]): Promise<boolean> {
  const policyId = constraints?.requiresAcceptance?.policy;
  if (policyId && !(await acceptedPolicy(ctx, { policyId, personId }))) return false;
  if (!constraints?.excludeOwnLine || personId === null) return true;
  for (const subject of subjects) {
    if (!subject.relationshipId || await inOwnLine(ctx, personId, subject.relationshipId)) return false;
  }
  return true;
}

/**
 * The users holding, now, one Grant of `profile` (its key) that covers every subject and carries
 * `dataClass` when one is asked, each once, with the Person linked to them.
 */
export async function profileHolders(ctx: OperationContext, input: { profile: string; subjects: readonly HolderSubject[]; dataClass?: DataClass | null }): Promise<ProfileHolder[]> {
  if (input.subjects.length === 0) return [];
  const now = ctx.clock.now();
  const grants = await ctx.tx.select({
    userId: accessGrant.hostUserId,
    legalEntityIds: accessGrant.legalEntityIds,
    unitIds: accessGrant.unitIds,
    dataClasses: accessProfileVersion.dataClasses,
    constraints: accessGrant.constraints,
    personId: personUserLink.personId,
  })
    .from(accessGrant)
    .innerJoin(accessProfileVersion, and(eq(accessProfileVersion.organizationId, accessGrant.organizationId), eq(accessProfileVersion.id, accessGrant.profileVersionId)))
    .innerJoin(accessProfile, and(eq(accessProfile.organizationId, accessProfileVersion.organizationId), eq(accessProfile.id, accessProfileVersion.profileId)))
    .leftJoin(personUserLink, and(
      eq(personUserLink.organizationId, accessGrant.organizationId),
      eq(personUserLink.hostUserId, accessGrant.hostUserId),
      isNull(personUserLink.unlinkedAt),
    ))
    .where(and(
      eq(accessGrant.organizationId, ctx.organization.id),
      eq(accessProfile.key, input.profile),
      ne(accessGrant.kind, 'break_glass'),
      // An area Grant opens that area's work over the people it assigns; it is no standing
      // authority to route to.
      isNull(accessGrant.populationKind),
      lte(accessGrant.startsAt, now),
      or(isNull(accessGrant.endedAt), gt(accessGrant.endedAt, now)),
      or(isNull(accessGrant.endsAt), gt(accessGrant.endsAt, now)),
    ));
  const holders = new Map<string, ProfileHolder>();
  for (const grant of grants) {
    if (holders.has(grant.userId)) continue;
    if (input.dataClass && !grant.dataClasses.includes(input.dataClass)) continue;
    let covers = true;
    for (const subject of input.subjects) {
      if (grant.legalEntityIds !== null && !grant.legalEntityIds.includes(subject.legalEntityId)) covers = false;
      else if (grant.unitIds !== null) covers = subject.relationshipId ? await inUnits(ctx, grant.unitIds, subject.relationshipId) : false;
      if (!covers) break;
    }
    if (covers && await constraintsAllow(ctx, grant.constraints, grant.personId ?? null, input.subjects)) {
      holders.set(grant.userId, { userId: grant.userId, personId: grant.personId ?? null });
    }
  }
  return [...holders.values()].sort((a, b) => (a.userId < b.userId ? -1 : a.userId > b.userId ? 1 : 0));
}

/** A Grant in force whose population reaches some of the subjects asked about. */
export interface GrantOver {
  readonly grantId: Id;
  readonly userId: string;
  /** The holder's name as last seen, or `null` when the Host User was never seen. */
  readonly userName: string | null;
  readonly profileKey: string;
  readonly profileLabelKey: string | null;
  readonly profileName: string | null;
  readonly kind: GrantKind;
  /** The planned end, or `null` while open-ended. */
  readonly endsAt: Instant | null;
  readonly dataClasses: readonly DataClass[];
}

/**
 * The Grants in force now whose population reaches at least one of the subjects (a relationship
 * with its Legal Entity), each once, break-glass Grants included and marked by their kind: who can
 * see a Person through a Grant, for the people area's Access tab. It says nothing about what the
 * Grant's capabilities allow; the derived rules (the person themself, the reporting line) are the
 * caller's to add.
 */
export async function grantsOver(ctx: OperationContext, input: { subjects: readonly HolderSubject[] }): Promise<GrantOver[]> {
  if (input.subjects.length === 0) return [];
  const now = ctx.clock.now();
  const rows = await ctx.tx.select({
    grantId: accessGrant.id,
    userId: accessGrant.hostUserId,
    userName: accessSeenUser.name,
    legalEntityIds: accessGrant.legalEntityIds,
    unitIds: accessGrant.unitIds,
    kind: accessGrant.kind,
    endsAt: accessGrant.endsAt,
    dataClasses: accessProfileVersion.dataClasses,
    profileKey: accessProfile.key,
    profileLabelKey: accessProfile.labelKey,
    profileName: accessProfile.name,
  })
    .from(accessGrant)
    .innerJoin(accessProfileVersion, and(eq(accessProfileVersion.organizationId, accessGrant.organizationId), eq(accessProfileVersion.id, accessGrant.profileVersionId)))
    .innerJoin(accessProfile, and(eq(accessProfile.organizationId, accessProfileVersion.organizationId), eq(accessProfile.id, accessProfileVersion.profileId)))
    .leftJoin(accessSeenUser, and(eq(accessSeenUser.organizationId, accessGrant.organizationId), eq(accessSeenUser.hostUserId, accessGrant.hostUserId)))
    .where(and(
      eq(accessGrant.organizationId, ctx.organization.id),
      lte(accessGrant.startsAt, now),
      or(isNull(accessGrant.endedAt), gt(accessGrant.endedAt, now)),
      or(isNull(accessGrant.endsAt), gt(accessGrant.endsAt, now)),
    ));
  const out: GrantOver[] = [];
  for (const row of rows) {
    let reaches = false;
    for (const subject of input.subjects) {
      if (row.legalEntityIds !== null && !row.legalEntityIds.includes(subject.legalEntityId)) continue;
      if (row.unitIds !== null && !(subject.relationshipId && await inUnits(ctx, row.unitIds, subject.relationshipId))) continue;
      reaches = true;
      break;
    }
    if (!reaches) continue;
    out.push({
      grantId: row.grantId,
      userId: row.userId,
      userName: row.userName ?? null,
      profileKey: row.profileKey,
      profileLabelKey: row.profileLabelKey ?? null,
      profileName: row.profileName ?? null,
      kind: row.kind,
      endsAt: row.endsAt ?? null,
      dataClasses: row.dataClasses,
    });
  }
  return out.sort((a, b) => (a.userName ?? a.userId).localeCompare(b.userName ?? b.userId) || (a.grantId < b.grantId ? -1 : 1));
}

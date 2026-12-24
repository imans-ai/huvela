/**
 * The access context of the current actor (ADR 0008): the Host User, the Person linked to them,
 * that Person's relationships in force today, their Actor Stage (ADR 0081) and their Grants. Built once per request as a context
 * contribution, and built again within the request when a command of this module changed a Grant
 * or a link, or when the day turned.
 *
 * Building it also records the Host User as seen in the Organization: the only users a Grant or a
 * link may name are the ones Huvela has seen sign in.
 */
import { and, eq, gt, isNull, lte, ne, or } from 'drizzle-orm';
import { HuvelaError } from '../errors';
import { type CommandContext, type OperationContext, afterCommit, defineContribution, defineTransactionState } from '../http';
import type { Id } from '../ids';
import { people } from '../people-port';
import type { LocalDate } from '../time';
import { type GrantFacts, CLINICAL_PROFILES } from './domain/rules';
import { type ActorStage, actorStage } from './domain/stage';
import { accessToday } from './kinds';
import { accessGrant, accessProfile, accessProfileVersion, accessSeenUser, personUserLink } from './schema';

export interface AccessContext {
  /** The Host User acting (or the one a machine principal acts as); null for a job. */
  readonly userId: string | null;
  /** The Person linked to that user, if any. */
  readonly personId: Id | null;
  /** The linked Person's relationships in force today: where the reporting-line rule starts. */
  readonly relationshipIds: readonly Id[];
  /**
   * The Actor Stage of a linked actor today (ADR 0081): `pre_hire` while none of the Person's
   * relationships has started, `former` once all have ended, `worker` otherwise. `null` for an
   * actor linked to no Person (they act through Grants alone) and while no people port serves the
   * Organization.
   */
  readonly stage: ActorStage | null;
  /** The user's Grants not ended yet (some may start later; the rule checks each against now). */
  readonly grants: readonly GrantFacts[];
  /** The date authority is evaluated on. */
  readonly today: LocalDate;
}

let generation = 0;

const changedHere = defineTransactionState('access.changed', () => ({ changed: false }));

/**
 * Called by every command that changes a Grant or a link. Inside that transaction the context is
 * built afresh on every ask (it must see the change, and must not outlive a rollback); contexts
 * built before the commit are rebuilt after it.
 */
export function accessChanged(ctx: CommandContext): void {
  if (changedHere.of(ctx).changed) return;
  changedHere.of(ctx).changed = true;
  generation += 1;
  afterCommit(ctx, () => {
    generation += 1;
  });
}

interface Slot {
  key: string | null;
  value: Promise<AccessContext> | null;
}

const slot = defineContribution<Slot>('access', () => ({ key: null, value: null }));

/** The Host User an access decision is about. */
export function actingUserId(ctx: OperationContext): string | null {
  return ctx.actor.kind === 'user' ? ctx.actor.userId : ctx.actor.actsAsUserId ?? null;
}

/** Current sharing audience membership, not authority over any population. */
export async function activeProfileKeys(ctx: OperationContext): Promise<readonly string[]> {
  const userId = actingUserId(ctx);
  if (userId === null) return [];
  const now = ctx.clock.now();
  const rows = await ctx.tx.selectDistinct({ key: accessProfile.key }).from(accessGrant)
    .innerJoin(accessProfileVersion, and(eq(accessProfileVersion.organizationId, accessGrant.organizationId), eq(accessProfileVersion.id, accessGrant.profileVersionId)))
    .innerJoin(accessProfile, and(eq(accessProfile.organizationId, accessGrant.organizationId), eq(accessProfile.id, accessProfileVersion.profileId)))
    .where(and(eq(accessGrant.organizationId, ctx.organization.id), eq(accessGrant.hostUserId, userId), ne(accessGrant.kind, 'break_glass'),
      isNull(accessGrant.populationKind), lte(accessGrant.startsAt, now),
      or(isNull(accessGrant.endedAt), gt(accessGrant.endedAt, now)), or(isNull(accessGrant.endsAt), gt(accessGrant.endsAt, now))));
  return rows.map(({ key }) => key);
}

/** Records a signed-in Host User as seen in the Organization, writing only when the record is not current. */
async function noteSeen(ctx: OperationContext): Promise<void> {
  if (ctx.actor.kind !== 'user') return;
  const [found] = await ctx.tx.select({ name: accessSeenUser.name }).from(accessSeenUser)
    .where(and(eq(accessSeenUser.organizationId, ctx.organization.id), eq(accessSeenUser.hostUserId, ctx.actor.userId)));
  if (found?.name === ctx.actor.name) return;
  await recordSeenUser(ctx, { hostUserId: ctx.actor.userId, name: ctx.actor.name, email: null });
}

/** Inserts or refreshes a seen Host User. Bookkeeping of who signed in, not a change of access. */
export async function recordSeenUser(ctx: OperationContext, user: { hostUserId: string; name: string; email: string | null }): Promise<void> {
  const now = ctx.clock.now();
  await ctx.tx.insert(accessSeenUser)
    .values({ organizationId: ctx.organization.id, hostUserId: user.hostUserId, name: user.name, email: user.email, firstSeenAt: now, lastSeenAt: now })
    .onConflictDoUpdate({
      target: [accessSeenUser.organizationId, accessSeenUser.hostUserId],
      set: { name: user.name, lastSeenAt: now },
    });
}

/** The Person a Host User is linked to now, if any. */
export async function linkedPerson(ctx: OperationContext, hostUserId: string): Promise<Id | null> {
  const [link] = await ctx.tx.select({ personId: personUserLink.personId }).from(personUserLink)
    .where(and(eq(personUserLink.organizationId, ctx.organization.id), eq(personUserLink.hostUserId, hostUserId), isNull(personUserLink.unlinkedAt)));
  return link?.personId ?? null;
}

/** A user's Grants not ended at `now`, with what their profile version carries, their constraints and an area Grant's population kind and record. */
export async function grantsOf(ctx: OperationContext, hostUserId: string): Promise<GrantFacts[]> {
  const now = ctx.clock.now();
  const rows = await ctx.tx.select({
    id: accessGrant.id,
    kind: accessGrant.kind,
    capabilities: accessProfileVersion.capabilities,
    dataClasses: accessProfileVersion.dataClasses,
    aggregateEntitlements: accessProfileVersion.aggregateEntitlements,
    legalEntityIds: accessGrant.legalEntityIds,
    unitIds: accessGrant.unitIds,
    startsAt: accessGrant.startsAt,
    endsAt: accessGrant.endsAt,
    endedAt: accessGrant.endedAt,
    constraints: accessGrant.constraints,
    profileKey: accessProfile.key,
    populationKind: accessGrant.populationKind,
    populationRef: accessGrant.populationRef,
    resourceKind: accessGrant.resourceKind,
    resourceId: accessGrant.resourceId,
  })
    .from(accessGrant)
    .innerJoin(accessProfileVersion, and(eq(accessProfileVersion.organizationId, accessGrant.organizationId), eq(accessProfileVersion.id, accessGrant.profileVersionId)))
    .innerJoin(accessProfile, and(eq(accessProfile.organizationId, accessProfileVersion.organizationId), eq(accessProfile.id, accessProfileVersion.profileId)))
    .where(and(
      eq(accessGrant.organizationId, ctx.organization.id),
      eq(accessGrant.hostUserId, hostUserId),
      or(isNull(accessGrant.endedAt), gt(accessGrant.endedAt, now)),
      or(isNull(accessGrant.endsAt), gt(accessGrant.endsAt, now)),
    ));
  return rows.map(({ profileKey, aggregateEntitlements, populationKind, populationRef, resourceKind, resourceId, ...grant }) => ({
    ...grant,
    aggregateEntitlements: aggregateEntitlements ?? [],
    clinical: CLINICAL_PROFILES.includes(profileKey),
    populationKind: populationKind !== null && populationRef !== null ? { code: populationKind, ref: populationRef } : null,
    resource: resourceKind !== null && resourceId !== null ? { kind: resourceKind, id: resourceId } : null,
  }));
}

/**
 * The relationships of a linked Person in force on a date and the Person's Actor Stage that day;
 * none and no stage while no people port serves the Organization.
 */
export async function employmentOf(ctx: OperationContext, personId: Id, on: LocalDate): Promise<{ relationshipIds: Id[]; stage: ActorStage | null }> {
  try {
    const inForce = await people(ctx).relationshipsOf(ctx, { personId, on });
    const history = inForce.length > 0 ? [] : await people(ctx).relationshipHistory(ctx, { personId });
    return { relationshipIds: inForce.map(item => item.relationshipId), stage: actorStage({ inForce: inForce.length, history, today: on }) };
  }
  catch (error) {
    if (HuvelaError.is(error, 'unsupported')) return { relationshipIds: [], stage: null };
    throw error;
  }
}

async function build(ctx: OperationContext, today: LocalDate): Promise<AccessContext> {
  await noteSeen(ctx);
  const userId = actingUserId(ctx);
  if (userId === null) return { userId, personId: null, relationshipIds: [], stage: null, grants: [], today };
  const personId = await linkedPerson(ctx, userId);
  const employment = personId ? await employmentOf(ctx, personId, today) : { relationshipIds: [], stage: null };
  return {
    userId,
    personId,
    ...employment,
    grants: await grantsOf(ctx, userId),
    today,
  };
}

/**
 * The access context of the actor: built the first time an operation of the request asks for it,
 * and again after a change of Grants or links, or when the date authority is evaluated on changed.
 */
export function accessContext(ctx: OperationContext): Promise<AccessContext> {
  const today = accessToday(ctx);
  if (changedHere.of(ctx).changed) return build(ctx, today);
  const held = slot.of(ctx);
  const key = `${generation}|${today}`;
  if (held.key !== key || held.value === null) {
    const value = build(ctx, today);
    held.key = key;
    held.value = value;
    value.catch(() => {
      if (held.value === value) {
        held.key = null;
        held.value = null;
      }
    });
  }
  return held.value;
}

/** The Person linked to the actor, if any (a viewer's own records are found through it). */
export async function linkedPersonOf(ctx: OperationContext): Promise<Id | null> {
  return (await accessContext(ctx)).personId;
}

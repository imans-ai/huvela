/**
 * Legal Holds (ADR 0011): an instruction, with a reason, that stops disposal over a scope (a Person,
 * a Legal Entity, an activity, a record instance such as one Candidacy, or any of them together)
 * while a dispute or an inspection lasts.
 * Placed and lifted with `huvela.holds.manage`; never edited and never deleted. Disposal re-checks
 * the holds in force when a batch is executed, not only when it was proposed.
 */
import { and, desc, eq, isNull, sql } from 'drizzle-orm';
import { recordAuditEvent } from '../audit';
import { type CommandContext, type OperationContext, defineCommand, defineQuery } from '../http';
import type { Id, SubjectRef } from '../ids';
import { getLegalEntity } from '../structure';
import type { Instant } from '../time';
import type { HoldScope } from './domain/holds';
import { notFound, refuse } from './errors';
import { instanceOf, instanceValues, storedInstance } from './instances';
import { legalHoldKind } from './kinds';
import { HOLDS_MANAGE, actorId, requirePermission, requireView } from './permissions';
import { declarationOf } from './registry';
import { legalHold } from './schema';

export interface HoldInput {
  /** Every part named must match a record; none named holds every record of the Organization. */
  readonly scope: {
    readonly personId?: Id | null;
    readonly legalEntityId?: Id | null;
    readonly activity?: string | null;
    /** One record instance (a Candidacy), its kind registered by the owner. */
    readonly instance?: SubjectRef | null;
  };
  readonly reason: string;
}

export interface HoldView extends HoldScope {
  readonly id: Id;
  readonly instance: SubjectRef | null;
  readonly reason: string;
  readonly placedAt: Instant;
  readonly placedBy: string;
  readonly liftedAt: Instant | null;
  readonly liftedBy: string | null;
  readonly liftReason: string | null;
  readonly inForce: boolean;
  readonly version: number;
}

type HoldRow = typeof legalHold.$inferSelect;

const text = (value: string | null | undefined): string | null => value?.trim() || null;

function holdView(row: HoldRow): HoldView {
  return {
    id: row.id,
    personId: row.personId,
    legalEntityId: row.legalEntityId,
    activity: row.activity,
    instance: storedInstance(row),
    reason: row.reason,
    placedAt: row.placedAt,
    placedBy: row.placedBy,
    liftedAt: row.liftedAt,
    liftedBy: row.liftedBy,
    liftReason: row.liftReason,
    inForce: row.liftedAt === null,
    version: row.version,
  };
}

/** The scopes of the holds in force, for the disposal path. */
export async function holdsInForce(ctx: OperationContext): Promise<HoldScope[]> {
  const rows = await ctx.tx.select({
    personId: legalHold.personId,
    legalEntityId: legalHold.legalEntityId,
    activity: legalHold.activity,
    instanceKind: legalHold.instanceKind,
    instanceId: legalHold.instanceId,
  }).from(legalHold)
    .where(and(eq(legalHold.organizationId, ctx.organization.id), isNull(legalHold.liftedAt)));
  return rows.map(row => ({ personId: row.personId, legalEntityId: row.legalEntityId, activity: row.activity, instance: storedInstance(row) }));
}

/** Writes a hold with its audit event; the command and the demo seed go through here. */
export async function insertHold(ctx: CommandContext, input: HoldInput): Promise<HoldView> {
  const reason = text(input.reason);
  if (reason === null) throw refuse('invalid_input', 'reason_required', ['reason']);
  const activity = text(input.scope.activity);
  if (activity !== null && !declarationOf(activity)) throw refuse('invalid_input', 'unknown_activity', ['scope', 'activity']);
  const legalEntityId = input.scope.legalEntityId ?? null;
  if (legalEntityId !== null) await getLegalEntity(ctx, { id: legalEntityId });
  const personId = input.scope.personId ?? null;
  const instance = instanceOf(input.scope, ['scope', 'instance']);
  const [row] = await ctx.tx.insert(legalHold).values({
    organizationId: ctx.organization.id,
    personId,
    legalEntityId,
    activity,
    ...instanceValues(instance),
    reason,
    placedAt: ctx.clock.now(),
    placedBy: actorId(ctx),
  }).returning();
  await recordAuditEvent(ctx, {
    action: 'privacy.legal_hold.placed',
    subject: { kind: legalHoldKind, id: row!.id, legalEntityId: legalEntityId ?? undefined, personId: personId ?? undefined },
    reason,
  });
  return holdView(row!);
}

/** Places a Legal Hold over a scope with a reason. */
export const placeHold = defineCommand('privacy.placeHold', async (ctx, input: HoldInput): Promise<HoldView> => {
  requirePermission(ctx, HOLDS_MANAGE);
  return insertHold(ctx, input);
});

/** Lifts a hold in force, with a reason. Send its `version` as the expected version. */
export const liftHold = defineCommand('privacy.liftHold', async (ctx, input: { id: Id; reason: string }): Promise<HoldView> => {
  requirePermission(ctx, HOLDS_MANAGE);
  const [row] = await ctx.tx.select().from(legalHold)
    .where(and(eq(legalHold.organizationId, ctx.organization.id), eq(legalHold.id, input.id)))
    .for('update');
  if (!row) throw notFound('legal_hold');
  ctx.expectVersion(row.version);
  if (row.liftedAt !== null) throw refuse('domain_rule_violated', 'hold_already_lifted');
  const reason = text(input.reason);
  if (reason === null) throw refuse('invalid_input', 'reason_required', ['reason']);
  const [lifted] = await ctx.tx.update(legalHold)
    .set({ liftedAt: ctx.clock.now(), liftedBy: actorId(ctx), liftReason: reason, version: sql`${legalHold.version} + 1` })
    .where(eq(legalHold.id, row.id))
    .returning();
  await recordAuditEvent(ctx, {
    action: 'privacy.legal_hold.lifted',
    subject: { kind: legalHoldKind, id: row.id, legalEntityId: row.legalEntityId ?? undefined, personId: row.personId ?? undefined },
    reason,
    changes: [{ table: legalHold, id: row.id, fields: [legalHold.liftedAt] }],
  });
  return holdView(lifted!);
});

/** The Organization's holds, those in force first, newest first; lifted ones only when asked. */
export const listHolds = defineQuery('privacy.listHolds', async (ctx, input: { includeLifted?: boolean }): Promise<HoldView[]> => {
  requireView(ctx);
  const rows = await ctx.tx.select().from(legalHold)
    .where(and(eq(legalHold.organizationId, ctx.organization.id), input.includeLifted ? undefined : isNull(legalHold.liftedAt)))
    .orderBy(sql`${legalHold.liftedAt} is not null`, desc(legalHold.placedAt), desc(legalHold.id));
  return rows.map(holdView);
});

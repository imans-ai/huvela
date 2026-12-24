/**
 * Open-tier statistics over retained-restricted records (ADR 0162, amending ADR 0011).
 *
 * "Out of analytics" for a retained-restricted record means out of person-level use. An activity
 * may declare `countsInOpenTierStatistics` (the workforce-statistics activity of `people`): its
 * records then keep counting in open-tier statistics until disposal, which deletes them with the
 * record. A data subject's objection (`objectToStatistics`) takes their records out of every new
 * computation, active or restricted, and tells the owner through its `onObjection` handler.
 *
 * Hidden here: which activities may count, the retention states that still count, the objection
 * rows and the owner's handler.
 */
import { type SQL, and, eq, isNull, notExists, sql } from 'drizzle-orm';
import type { AnyPgColumn } from 'drizzle-orm/pg-core';
import { recordAuditEvent } from '../audit';
import { type OperationContext, defineCommand } from '../http';
import type { Id } from '../ids';
import type { Instant } from '../time';
import { refuse } from './errors';
import { statisticsObjectionKind } from './kinds';
import { PRIVACY_MANAGE, actorId, requirePermission } from './permissions';
import { declarationOf } from './registry';
import { retentionState, statisticsObjection } from './schema';

/** The declaration of an activity that may count in statistics, else the refusal that says why. */
export function countingActivity(activity: string) {
  const entry = declarationOf(activity);
  if (!entry) throw refuse('invalid_input', 'unknown_activity', ['activity']);
  if (entry.declaration.countsInOpenTierStatistics !== true) throw refuse('domain_rule_violated', 'not_counted_in_statistics', ['activity']);
  return entry.declaration;
}

/** Whether the Person objected to the activity counting their records. */
export async function hasObjected(ctx: OperationContext, input: { activity: string; personId: Id }): Promise<boolean> {
  const [row] = await ctx.tx.select({ id: statisticsObjection.id }).from(statisticsObjection).where(and(
    eq(statisticsObjection.organizationId, ctx.organization.id),
    eq(statisticsObjection.activity, input.activity),
    eq(statisticsObjection.personId, input.personId),
  ));
  return row !== undefined;
}

/**
 * A predicate for an owner's open-tier statistics query over an activity that declares
 * `countsInOpenTierStatistics`: it keeps the Person's active and retained-restricted records, and
 * leaves out disposed records and the Persons who objected. It is for aggregates only: a query that
 * lists, drills into or explores by person uses `activeOnly` instead.
 *
 * ```ts
 * .where(and(eq(spine.organizationId, ctx.organization.id), countedInStatistics(ctx, { activity: 'people.workforce_statistics', person: spine.personId })))
 * ```
 */
export function countedInStatistics(ctx: OperationContext, input: {
  activity: string;
  person: AnyPgColumn;
  legalEntity?: AnyPgColumn;
}): SQL {
  countingActivity(input.activity);
  return and(
    notExists(ctx.tx.select({ one: sql`1` }).from(statisticsObjection).where(and(
      eq(statisticsObjection.organizationId, ctx.organization.id),
      eq(statisticsObjection.activity, input.activity),
      eq(statisticsObjection.personId, input.person),
    ))),
    notExists(ctx.tx.select({ one: sql`1` }).from(retentionState).where(and(
      eq(retentionState.organizationId, ctx.organization.id),
      eq(retentionState.activity, input.activity),
      eq(retentionState.personId, input.person),
      input.legalEntity ? eq(retentionState.legalEntityId, input.legalEntity) : undefined,
      isNull(retentionState.instanceId),
      eq(retentionState.state, 'disposed'),
    ))),
  ) as SQL;
}

export interface ObjectionView {
  readonly activity: string;
  readonly personId: Id;
  readonly objectedAt: Instant;
}

/**
 * Records that a data subject objected to an activity counting their records in open-tier
 * statistics (LGPD art. 18 §2), for `huvela.privacy.manage`. From then on `countedInStatistics`
 * leaves them out and `admitRead` with `aggregate` refuses their records; the activity's
 * `onObjection` handler runs in the same transaction so its owner can remove the Person's rows
 * from what it computes next. Saying it again changes nothing. Only an activity that declares
 * `countsInOpenTierStatistics` takes an objection (`domain_rule_violated`, `not_counted_in_statistics`).
 */
export const objectToStatistics = defineCommand('privacy.objectToStatistics', async (ctx, input: { activity: string; personId: Id }): Promise<ObjectionView> => {
  requirePermission(ctx, PRIVACY_MANAGE);
  const declaration = countingActivity(input.activity);
  const [existing] = await ctx.tx.select().from(statisticsObjection).where(and(
    eq(statisticsObjection.organizationId, ctx.organization.id),
    eq(statisticsObjection.activity, input.activity),
    eq(statisticsObjection.personId, input.personId),
  ));
  if (existing) {
    await recordAuditEvent(ctx, {
      action: 'privacy.statistics_objection.repeated',
      subject: { kind: statisticsObjectionKind, id: existing.id, personId: input.personId },
    });
    return { activity: existing.activity, personId: existing.personId, objectedAt: existing.objectedAt };
  }
  const [row] = await ctx.tx.insert(statisticsObjection).values({
    organizationId: ctx.organization.id,
    activity: input.activity,
    personId: input.personId,
    objectedAt: ctx.clock.now(),
    recordedBy: actorId(ctx),
  }).returning() as [typeof statisticsObjection.$inferSelect];
  await declaration.onObjection?.(ctx, input.personId);
  await recordAuditEvent(ctx, {
    action: 'privacy.statistics_objection.recorded',
    subject: { kind: statisticsObjectionKind, id: row.id, personId: input.personId },
    changes: [{ table: statisticsObjection, id: row.id, fields: [statisticsObjection.activity] }],
  });
  return { activity: row.activity, personId: row.personId, objectedAt: row.objectedAt };
});

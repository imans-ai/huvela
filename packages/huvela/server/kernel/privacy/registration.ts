/**
 * What the privacy module registers at boot, called from its composition file: the subject kinds of
 * its records, the handlers of its Work Kinds, and how its Person ids move when two Persons are
 * merged (Persons' records, holds, objections and the Persons clocked items name).
 */
import { and, eq, sql } from 'drizzle-orm';
import type { CommandContext } from '../http';
import { type Id, subjectKinds } from '../ids';
import { type MergeRepoint, registerMergeRepoint } from '../people-port';
import { registerWorkHandler } from '../scheduler';
import { executeScheduled, sweep } from './disposal';
import { sameInstance, storedInstance } from './instances';
import { clockedItemKind, disposalBatchKind, legalHoldKind, personExportKind, processingOverlayKind, retentionConfirmationKind, retentionStateKind, statisticsObjectionKind } from './kinds';
import { clockedItem, disposalBatchItem, disposalClockedItem, legalHold, retentionState, statisticsObjection } from './schema';
import { disposeWork, sweepWork } from './work';

/** The later of two due dates, `null` (retained without end) being the latest. */
function later<T extends string>(a: T | null, b: T | null): T | null {
  if (a === null || b === null) return null;
  return a > b ? a : b;
}

/**
 * Moves the merged-away Person's ids to the surviving Person. Two records of the same activity at
 * the same Legal Entity (and the same instance, or both without one) become the surviving one, kept as long as the longer of the two: active if
 * either was, else counted from the later anchor. Holds on either Person then cover the survivor.
 */
async function repoint(ctx: CommandContext, input: { readonly from: Id; readonly to: Id }): Promise<void> {
  const organization = eq(legalHold.organizationId, ctx.organization.id);
  await ctx.tx.update(legalHold).set({ personId: input.to }).where(and(organization, eq(legalHold.personId, input.from)));
  await ctx.tx.update(disposalBatchItem).set({ personId: input.to })
    .where(and(eq(disposalBatchItem.organizationId, ctx.organization.id), eq(disposalBatchItem.personId, input.from)));

  // Clocked items, and the batches listing them, name the survivor instead.
  const survivorOf = (personIds: readonly Id[]): Id[] => [...new Set(personIds.map(id => (id === input.from ? input.to : id)))];
  const naming = JSON.stringify([input.from]);
  const items = await ctx.tx.select({ id: clockedItem.id, personIds: clockedItem.personIds }).from(clockedItem)
    .where(and(eq(clockedItem.organizationId, ctx.organization.id), sql`${clockedItem.personIds} @> ${naming}::jsonb`));
  for (const item of items) await ctx.tx.update(clockedItem).set({ personIds: survivorOf(item.personIds) }).where(eq(clockedItem.id, item.id));
  const listed = await ctx.tx.select({ id: disposalClockedItem.id, personIds: disposalClockedItem.personIds }).from(disposalClockedItem)
    .where(and(eq(disposalClockedItem.organizationId, ctx.organization.id), sql`${disposalClockedItem.personIds} @> ${naming}::jsonb`));
  for (const item of listed) await ctx.tx.update(disposalClockedItem).set({ personIds: survivorOf(item.personIds) }).where(eq(disposalClockedItem.id, item.id));

  // An objection by either Person stands for the survivor; where both objected, one row remains.
  const objections = await ctx.tx.select().from(statisticsObjection)
    .where(and(eq(statisticsObjection.organizationId, ctx.organization.id), eq(statisticsObjection.personId, input.from)));
  for (const objection of objections) {
    const [survivor] = await ctx.tx.select({ id: statisticsObjection.id }).from(statisticsObjection).where(and(
      eq(statisticsObjection.organizationId, ctx.organization.id),
      eq(statisticsObjection.personId, input.to),
      eq(statisticsObjection.activity, objection.activity),
    ));
    if (survivor) await ctx.tx.delete(statisticsObjection).where(eq(statisticsObjection.id, objection.id));
    else await ctx.tx.update(statisticsObjection).set({ personId: input.to }).where(eq(statisticsObjection.id, objection.id));
  }

  const records = await ctx.tx.select().from(retentionState)
    .where(and(eq(retentionState.organizationId, ctx.organization.id), eq(retentionState.personId, input.from)));
  for (const record of records) {
    const [survivor] = await ctx.tx.select().from(retentionState).where(and(
      eq(retentionState.organizationId, ctx.organization.id),
      eq(retentionState.personId, input.to),
      eq(retentionState.activity, record.activity),
      eq(retentionState.legalEntityId, record.legalEntityId),
      sameInstance(retentionState, storedInstance(record)),
    ));
    if (!survivor) {
      await ctx.tx.update(retentionState).set({ personId: input.to }).where(eq(retentionState.id, record.id));
      continue;
    }
    if (survivor.state === 'disposed') continue;
    const active = record.state === 'active' || survivor.state === 'active';
    await ctx.tx.update(retentionState).set({
      state: active ? 'active' : 'retained_restricted',
      anchor: record.anchor > survivor.anchor ? record.anchor : survivor.anchor,
      dueOn: active ? null : later(record.dueOn, survivor.dueOn),
    }).where(eq(retentionState.id, survivor.id));
    // The merged-away record now describes nobody: it is never proposed for disposal.
    if (record.state === 'retained_restricted') await ctx.tx.update(retentionState).set({ state: 'active', dueOn: null }).where(eq(retentionState.id, record.id));
  }
}

const mergeRepoint: MergeRepoint = {
  module: 'privacy',
  moves: [
    legalHold.personId, disposalBatchItem.personId, retentionState.personId, statisticsObjection.personId, clockedItem.personIds, disposalClockedItem.personIds,
  ],
  repoint,
};

export function registerPrivacy(): void {
  subjectKinds.register(processingOverlayKind, 'privacy');
  subjectKinds.register(retentionStateKind, 'privacy');
  subjectKinds.register(legalHoldKind, 'privacy');
  subjectKinds.register(disposalBatchKind, 'privacy');
  subjectKinds.register(retentionConfirmationKind, 'privacy');
  subjectKinds.register(personExportKind, 'privacy');
  subjectKinds.register(statisticsObjectionKind, 'privacy');
  subjectKinds.register(clockedItemKind, 'privacy');
  registerWorkHandler(sweepWork, ctx => sweep(ctx));
  registerWorkHandler(disposeWork, (ctx, work) => executeScheduled(ctx, work.payload.batchId));
  registerMergeRepoint(mergeRepoint);
}

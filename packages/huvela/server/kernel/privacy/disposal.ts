/**
 * The disposal path (ADR 0011): proposed by the system, approved in batches by a person, executed by
 * one privileged function, audited. Nothing else deletes personal data a declaration covers.
 *
 * - A proposal lists the retained-restricted records (each record instance on its own) that are due
 *   (their period has run from their anchor), whose activity has an erase handler, that no Legal
 *   Hold covers and that no open batch already lists. The sweep proposes on the day records fall
 *   due; anyone with `huvela.privacy.manage` may ask for a proposal at any time.
 * - Approval needs `huvela.disposal.approve`; it is a permissioned command, not an Approval Case.
 * - Execution runs right after approval through the scheduler (or by a person who may approve). For
 *   each record it re-checks the holds and the due date, then calls the activity's erase handler
 *   inside `underDisposal`, so the handler may delete immutable rows (Evidence, audit events) whole;
 *   the evidence chain keeps their hashes and stays verifiable.
 * - A batch also lists the clocked items that are due by their item clock, whose clock is
 *   registered, that no Legal Hold covers and that no open batch lists; execution re-checks them
 *   the same way and calls the clock's `dispose` for each item alone.
 */
import { and, asc, desc, eq, ne, notInArray, sql } from 'drizzle-orm';
import { exemptFromAudit, recordAuditEvent, underDisposal } from '../audit';
import { type CommandContext, type OperationContext, defineCommand, defineQuery } from '../http';
import type { Id, SubjectRef } from '../ids';
import { schedule } from '../scheduler';
import { type LegalEntityView, getLegalEntity } from '../structure';
import type { Instant, LocalDate } from '../time';
import { type Candidate, holdCovers, proposeFrom } from './domain/holds';
import { holdCoversItem, itemDue } from './domain/items';
import { isDue } from './domain/retention';
import { notFound, refuse } from './errors';
import { holdsInForce } from './holds';
import { instanceValues, storedInstance } from './instances';
import { clockedItemSubject, itemClockOf } from './items';
import { disposalBatchKind, privacyToday, retentionStateKind } from './kinds';
import { DISPOSAL_APPROVE, PRIVACY_MANAGE, actorId, requirePermission, requireView } from './permissions';
import { declarationOf } from './registry';
import { computeDue, scheduleSweep } from './retention';
import { type DisposalBatchState, type DisposalOutcome, clockedItem, disposalBatch, disposalBatchItem, disposalClockedItem, retentionState } from './schema';
import { disposeWork } from './work';

export interface DisposalItemView {
  readonly id: Id;
  readonly activity: string;
  readonly legalEntityId: Id;
  readonly personId: Id;
  /** The record instance (a Candidacy) when the owner keeps one record per instance. */
  readonly instance: SubjectRef | null;
  readonly dueOn: LocalDate;
  /** The legal minimum this record's due date relies on awaits a specialist's validation, or its default period a confirmation. */
  readonly awaitingValidation: boolean;
  readonly outcome: DisposalOutcome;
}

/** One clocked item a batch lists: disposed of alone by its clock's owner. */
export interface DisposalClockedItemView {
  readonly id: Id;
  /** The item clock's key (`intranet.first_opened`). */
  readonly clock: string;
  readonly activity: string;
  readonly item: SubjectRef;
  readonly legalEntityId: Id | null;
  readonly personIds: readonly Id[];
  readonly dueOn: LocalDate;
  readonly outcome: DisposalOutcome;
}

export interface DisposalBatchView {
  readonly id: Id;
  readonly state: DisposalBatchState;
  readonly proposedAt: Instant;
  /** `null`: the scheduled sweep proposed it. */
  readonly proposedBy: string | null;
  readonly approvedAt: Instant | null;
  readonly approvedBy: string | null;
  readonly approvalReason: string | null;
  readonly executedAt: Instant | null;
  readonly version: number;
  /** Some record relies on a legal minimum awaiting validation. */
  readonly awaitingValidation: boolean;
  readonly items: readonly DisposalItemView[];
  /** The clocked items it lists, each disposed of alone. */
  readonly clockedItems: readonly DisposalClockedItemView[];
}

type BatchRow = typeof disposalBatch.$inferSelect;
type RetentionRow = typeof retentionState.$inferSelect;
type ClockedItemRow = typeof clockedItem.$inferSelect;

async function batchView(ctx: OperationContext, row: BatchRow): Promise<DisposalBatchView> {
  const items = await ctx.tx.select().from(disposalBatchItem)
    .where(and(eq(disposalBatchItem.organizationId, ctx.organization.id), eq(disposalBatchItem.batchId, row.id)))
    .orderBy(asc(disposalBatchItem.dueOn), asc(disposalBatchItem.id));
  const clocked = await ctx.tx.select().from(disposalClockedItem)
    .where(and(eq(disposalClockedItem.organizationId, ctx.organization.id), eq(disposalClockedItem.batchId, row.id)))
    .orderBy(asc(disposalClockedItem.dueOn), asc(disposalClockedItem.id));
  return {
    id: row.id,
    state: row.state,
    proposedAt: row.proposedAt,
    proposedBy: row.proposedBy,
    approvedAt: row.approvedAt,
    approvedBy: row.approvedBy,
    approvalReason: row.approvalReason,
    executedAt: row.executedAt,
    version: row.version,
    awaitingValidation: items.some(item => item.awaitingValidation),
    items: items.map(item => ({
      id: item.id,
      activity: item.activity,
      legalEntityId: item.legalEntityId,
      personId: item.personId,
      instance: storedInstance(item),
      dueOn: item.dueOn,
      awaitingValidation: item.awaitingValidation,
      outcome: item.outcome,
    })),
    clockedItems: clocked.map(item => ({
      id: item.id,
      clock: item.clock,
      activity: item.activity,
      item: { kind: item.itemKind, id: item.itemId },
      legalEntityId: item.legalEntityId,
      personIds: item.personIds,
      dueOn: item.dueOn,
      outcome: item.outcome,
    })),
  };
}

async function findBatch(ctx: OperationContext, id: Id, options: { lock?: boolean } = {}): Promise<BatchRow> {
  const query = ctx.tx.select().from(disposalBatch).where(and(eq(disposalBatch.organizationId, ctx.organization.id), eq(disposalBatch.id, id)));
  const [row] = await (options.lock ? query.for('update') : query);
  if (!row) throw notFound('disposal_batch');
  return row;
}

/** Reads each Legal Entity once per operation. */
function entities(ctx: OperationContext): (id: Id) => Promise<LegalEntityView> {
  const cache = new Map<Id, Promise<LegalEntityView>>();
  return (id) => {
    let found = cache.get(id);
    if (!found) {
      found = getLegalEntity(ctx, { id });
      cache.set(id, found);
    }
    return found;
  };
}

/** Recomputes a record's due date and stores it when it moved (a dataset upgrade, a new period). */
async function refreshDue(ctx: CommandContext, row: RetentionRow, entity: LegalEntityView): Promise<{ dueOn: LocalDate | null; awaitingValidation: boolean }> {
  const computed = await computeDue(ctx, entity, row);
  if (computed.dueOn !== row.dueOn || computed.minimumMonths !== row.minimumMonths) {
    await ctx.tx.update(retentionState).set(computed).where(eq(retentionState.id, row.id));
    if (computed.dueOn !== null && computed.dueOn > privacyToday(ctx)) await scheduleSweep(ctx, row.id, computed.dueOn);
  }
  return computed;
}

/** A clocked item as a hold sees it. */
const heldItem = (row: ClockedItemRow) => ({
  activity: row.activity,
  legalEntityId: row.legalEntityId,
  personIds: row.personIds,
  item: { kind: row.itemKind, id: row.itemId },
});

/**
 * The clocked items due by `today` under their registered clock (recomputed from the clock's
 * triggers, so changed days count at once), covered by no hold and listed by no open batch.
 */
async function dueItems(ctx: CommandContext, holds: Awaited<ReturnType<typeof holdsInForce>>, today: LocalDate): Promise<{ row: ClockedItemRow; dueOn: LocalDate }[]> {
  const listed = ctx.tx.select({ id: disposalClockedItem.clockedItemId }).from(disposalClockedItem)
    .where(and(eq(disposalClockedItem.organizationId, ctx.organization.id), eq(disposalClockedItem.outcome, 'pending')));
  const rows = await ctx.tx.select().from(clockedItem)
    .where(and(
      eq(clockedItem.organizationId, ctx.organization.id),
      eq(clockedItem.state, 'counting'),
      notInArray(clockedItem.id, listed),
    ))
    .orderBy(asc(clockedItem.dueOn), asc(clockedItem.id));
  const due: { row: ClockedItemRow; dueOn: LocalDate }[] = [];
  for (const row of rows) {
    const clock = itemClockOf(row.clock);
    if (!clock) continue;
    const dueOn = itemDue(clock.triggers, row.dates);
    if (dueOn !== row.dueOn) await ctx.tx.update(clockedItem).set({ dueOn }).where(eq(clockedItem.id, row.id));
    if (dueOn === null || !isDue(dueOn, today)) continue;
    if (holds.some(hold => holdCoversItem(hold, heldItem(row)))) continue;
    due.push({ row, dueOn });
  }
  return due;
}

/**
 * Proposes one batch of what is disposable today, or returns `null` when nothing is. The sweep
 * (`proposedBy` null) and the command both come here.
 */
async function propose(ctx: CommandContext, proposedBy: string | null): Promise<DisposalBatchView | null> {
  const today = privacyToday(ctx);
  const listed = ctx.tx.select({ id: disposalBatchItem.retentionStateId }).from(disposalBatchItem)
    .where(and(eq(disposalBatchItem.organizationId, ctx.organization.id), eq(disposalBatchItem.outcome, 'pending')));
  const rows = await ctx.tx.select().from(retentionState)
    .where(and(
      eq(retentionState.organizationId, ctx.organization.id),
      eq(retentionState.state, 'retained_restricted'),
      notInArray(retentionState.id, listed),
    ))
    .orderBy(asc(retentionState.dueOn), asc(retentionState.id));
  const entity = entities(ctx);
  const candidates: Candidate<RetentionRow & { instance: SubjectRef | null; awaitingNow: boolean }>[] = [];
  for (const row of rows) {
    const registered = declarationOf(row.activity);
    if (!registered) continue;
    const computed = await refreshDue(ctx, row, await entity(row.legalEntityId));
    candidates.push({
      record: { ...row, instance: storedInstance(row), dueOn: computed.dueOn, awaitingNow: computed.awaitingValidation },
      due: computed.dueOn,
      erasable: registered.declaration.erase !== undefined,
    });
  }
  const holds = await holdsInForce(ctx);
  const { disposable } = proposeFrom(candidates, holds, today);
  const items = await dueItems(ctx, holds, today);
  if (disposable.length === 0 && items.length === 0) {
    exemptFromAudit(ctx, { reason: 'nothing is due for disposal' });
    return null;
  }
  const [batch] = await ctx.tx.insert(disposalBatch).values({
    organizationId: ctx.organization.id,
    state: 'proposed',
    proposedAt: ctx.clock.now(),
    proposedBy,
  }).returning();
  if (disposable.length > 0) {
    await ctx.tx.insert(disposalBatchItem).values(disposable.map(record => ({
      organizationId: ctx.organization.id,
      batchId: batch!.id,
      retentionStateId: record.id,
      activity: record.activity,
      legalEntityId: record.legalEntityId,
      personId: record.personId,
      ...instanceValues(record.instance),
      dueOn: record.dueOn!,
      awaitingValidation: record.awaitingNow,
      outcome: 'pending' as const,
    })));
  }
  if (items.length > 0) {
    await ctx.tx.insert(disposalClockedItem).values(items.map(item => ({
      organizationId: ctx.organization.id,
      batchId: batch!.id,
      clockedItemId: item.row.id,
      clock: item.row.clock,
      activity: item.row.activity,
      itemKind: item.row.itemKind,
      itemId: item.row.itemId,
      legalEntityId: item.row.legalEntityId,
      personIds: item.row.personIds,
      dueOn: item.dueOn,
      outcome: 'pending' as const,
    })));
  }
  await recordAuditEvent(ctx, { action: 'privacy.disposal_batch.proposed', subject: { kind: disposalBatchKind, id: batch!.id } });
  return batchView(ctx, batch!);
}

/** The scheduled sweep: proposes what fell due. */
export async function sweep(ctx: CommandContext): Promise<void> {
  await propose(ctx, null);
}

/**
 * Proposes a disposal batch now: every retained-restricted record that is due, erasable and held by
 * no Legal Hold, and not listed by an open batch. `null` when nothing is.
 */
export const proposeDisposal = defineCommand('privacy.proposeDisposal', async (ctx, _input: Record<string, never>): Promise<DisposalBatchView | null> => {
  requirePermission(ctx, PRIVACY_MANAGE);
  return propose(ctx, actorId(ctx));
});

/**
 * Approves a proposed batch (`huvela.disposal.approve`, else `no_permission`) with an optional
 * reason, and schedules its execution at once. Send the batch's `version` as the expected version.
 */
export const approveDisposal = defineCommand('privacy.approveDisposal', async (ctx, input: { batchId: Id; reason?: string | null }): Promise<DisposalBatchView> => {
  requirePermission(ctx, DISPOSAL_APPROVE);
  const row = await findBatch(ctx, input.batchId, { lock: true });
  ctx.expectVersion(row.version);
  if (row.state !== 'proposed') throw refuse('domain_rule_violated', 'batch_not_proposed');
  const reason = input.reason?.trim() || null;
  const [approved] = await ctx.tx.update(disposalBatch)
    .set({ state: 'approved', approvedAt: ctx.clock.now(), approvedBy: actorId(ctx), approvalReason: reason, version: sql`${disposalBatch.version} + 1` })
    .where(eq(disposalBatch.id, row.id))
    .returning();
  await recordAuditEvent(ctx, {
    action: 'privacy.disposal_batch.approved',
    subject: { kind: disposalBatchKind, id: row.id },
    reason: reason ?? undefined,
    changes: [{ table: disposalBatch, id: row.id, fields: [{ column: disposalBatch.state, from: 'proposed', to: 'approved' }] }],
  });
  await schedule(ctx, disposeWork, { subject: { kind: disposalBatchKind, id: row.id }, key: `dispose:${row.id}`, due: ctx.clock.now(), payload: { batchId: row.id } });
  return batchView(ctx, approved!);
});

/** What execution does with one listed record; the only place a declaration's erase handler runs. */
async function disposeOne(ctx: CommandContext, item: typeof disposalBatchItem.$inferSelect, context: {
  holds: Awaited<ReturnType<typeof holdsInForce>>;
  entity: (id: Id) => Promise<LegalEntityView>;
  batchId: Id;
}): Promise<DisposalOutcome> {
  const [record] = await ctx.tx.select().from(retentionState)
    .where(and(eq(retentionState.organizationId, ctx.organization.id), eq(retentionState.id, item.retentionStateId)))
    .for('update');
  if (!record || record.state !== 'retained_restricted') return 'deferred';
  const erase = declarationOf(record.activity)?.declaration.erase;
  if (!erase) return 'no_handler';
  const instance = storedInstance(record);
  if (context.holds.some(hold => holdCovers(hold, { ...record, instance }))) return 'held';
  const { dueOn } = await refreshDue(ctx, record, await context.entity(record.legalEntityId));
  if (!isDue(dueOn, privacyToday(ctx))) return 'deferred';

  await underDisposal(ctx, () => erase(ctx, record.personId, { legalEntityId: record.legalEntityId, ...(instance ? { instance } : {}) }));
  await ctx.tx.update(retentionState)
    .set({ state: 'disposed', disposedAt: ctx.clock.now(), disposalBatchId: context.batchId, version: sql`${retentionState.version} + 1` })
    .where(eq(retentionState.id, record.id));
  await recordAuditEvent(ctx, {
    action: 'privacy.retention.disposed',
    subject: { kind: retentionStateKind, id: record.id, legalEntityId: record.legalEntityId, personId: record.personId },
    changes: [{ table: retentionState, id: record.id, fields: [{ column: retentionState.state, from: 'retained_restricted', to: 'disposed' }] }],
  });
  return 'disposed';
}

/** What execution does with one listed clocked item; the only place a clock's `dispose` runs. */
async function disposeItem(ctx: CommandContext, listed: typeof disposalClockedItem.$inferSelect, context: {
  holds: Awaited<ReturnType<typeof holdsInForce>>;
  batchId: Id;
}): Promise<DisposalOutcome> {
  const [row] = await ctx.tx.select().from(clockedItem)
    .where(and(eq(clockedItem.organizationId, ctx.organization.id), eq(clockedItem.id, listed.clockedItemId)))
    .for('update');
  if (!row || row.state !== 'counting') return 'deferred';
  const clock = itemClockOf(row.clock);
  if (!clock) return 'no_handler';
  if (context.holds.some(hold => holdCoversItem(hold, heldItem(row)))) return 'held';
  const dueOn = itemDue(clock.triggers, row.dates);
  if (!isDue(dueOn, privacyToday(ctx))) return 'deferred';

  const item = heldItem(row);
  const deferred = await underDisposal(ctx, async () => (
    await clock.dispose(ctx, { item: item.item, legalEntityId: item.legalEntityId, personIds: item.personIds })
  ) === 'deferred');
  if (deferred) return 'deferred';
  await ctx.tx.update(clockedItem)
    .set({ state: 'disposed', dueOn, disposedAt: ctx.clock.now(), disposalBatchId: context.batchId, version: sql`${clockedItem.version} + 1` })
    .where(eq(clockedItem.id, row.id));
  await recordAuditEvent(ctx, {
    action: 'privacy.clocked_item.disposed',
    subject: clockedItemSubject(row),
    changes: [{ table: clockedItem, id: row.id, fields: [{ column: clockedItem.state, from: 'counting', to: 'disposed' }] }],
  });
  return 'disposed';
}

/** Executes an approved batch once; executing it again returns it as it is. */
async function execute(ctx: CommandContext, batchId: Id): Promise<DisposalBatchView> {
  const row = await findBatch(ctx, batchId, { lock: true });
  if (row.state === 'executed') {
    exemptFromAudit(ctx, { reason: 'the disposal batch was already executed' });
    return batchView(ctx, row);
  }
  if (row.state !== 'approved') throw refuse('domain_rule_violated', 'batch_not_approved');
  const items = await ctx.tx.select().from(disposalBatchItem)
    .where(and(eq(disposalBatchItem.organizationId, ctx.organization.id), eq(disposalBatchItem.batchId, row.id), eq(disposalBatchItem.outcome, 'pending')))
    .orderBy(asc(disposalBatchItem.id));
  const context = { holds: await holdsInForce(ctx), entity: entities(ctx), batchId: row.id };
  for (const item of items) {
    const outcome = await disposeOne(ctx, item, context);
    await ctx.tx.update(disposalBatchItem).set({ outcome }).where(eq(disposalBatchItem.id, item.id));
  }
  const clocked = await ctx.tx.select().from(disposalClockedItem)
    .where(and(eq(disposalClockedItem.organizationId, ctx.organization.id), eq(disposalClockedItem.batchId, row.id), eq(disposalClockedItem.outcome, 'pending')))
    .orderBy(asc(disposalClockedItem.id));
  for (const item of clocked) {
    const outcome = await disposeItem(ctx, item, context);
    await ctx.tx.update(disposalClockedItem).set({ outcome }).where(eq(disposalClockedItem.id, item.id));
  }
  const [executed] = await ctx.tx.update(disposalBatch)
    .set({ state: 'executed', executedAt: ctx.clock.now(), version: sql`${disposalBatch.version} + 1` })
    .where(eq(disposalBatch.id, row.id))
    .returning();
  await recordAuditEvent(ctx, {
    action: 'privacy.disposal_batch.executed',
    subject: { kind: disposalBatchKind, id: row.id },
    changes: [{ table: disposalBatch, id: row.id, fields: [{ column: disposalBatch.state, from: 'approved', to: 'executed' }] }],
  });
  return batchView(ctx, executed!);
}

/** The scheduled execution of an approved batch. */
export async function executeScheduled(ctx: CommandContext, batchId: Id): Promise<void> {
  await execute(ctx, batchId);
}

/**
 * Executes an approved batch now, instead of waiting for the scheduler; needs
 * `huvela.disposal.approve`. A batch not yet approved is refused (`batch_not_approved`).
 */
export const executeDisposal = defineCommand('privacy.executeDisposal', async (ctx, input: { batchId: Id }): Promise<DisposalBatchView> => {
  requirePermission(ctx, DISPOSAL_APPROVE);
  return execute(ctx, input.batchId);
});

/** One batch with its records and their outcomes. */
export const disposalBatchOf = defineQuery('privacy.disposalBatch', async (ctx, input: { id: Id }): Promise<DisposalBatchView> => {
  requireView(ctx);
  return batchView(ctx, await findBatch(ctx, input.id));
});

/** The Organization's batches, open ones first, newest first; executed ones only when asked. */
export const listDisposalBatches = defineQuery('privacy.disposalBatches', async (ctx, input: { includeExecuted?: boolean }): Promise<DisposalBatchView[]> => {
  requireView(ctx);
  const rows = await ctx.tx.select().from(disposalBatch)
    .where(and(eq(disposalBatch.organizationId, ctx.organization.id), input.includeExecuted ? undefined : ne(disposalBatch.state, 'executed')))
    .orderBy(sql`${disposalBatch.state} = 'executed'`, desc(disposalBatch.proposedAt), desc(disposalBatch.id));
  const views: DisposalBatchView[] = [];
  for (const row of rows) views.push(await batchView(ctx, row));
  return views;
});

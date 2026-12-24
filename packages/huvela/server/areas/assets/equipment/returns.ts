/**
 * Returns (ADR 0083, ADR 0084). A Return closes a Custody, or part of a quantity-tracked one, with
 * the condition it came back in, evidence and a receipt Document the person keeps. A carry-over
 * between relationships (a transfer between Legal Entities) closes the old Custody as
 * `transferred`, with no physical return, and opens a new one under the new relationship with a new
 * term: never silent.
 *
 * Return-due lines are opened for a leaver or a move (`assets.collect_returns`): the leaver sees
 * what, where and by when, and a remote worker records a dispatch with a tracking reference. Past
 * the expected date the line is overdue when read; past the grace period due work opens one
 * `not_returned` Asset Occurrence. Termination pay never reads any of this.
 */
import { and, eq, inArray } from 'drizzle-orm';
import { linkedPersonOf } from '../../../kernel/access';
import { recordAuditEvent } from '../../../kernel/audit';
import { storeDocument, storeDocumentFor } from '../../../kernel/documents';
import { type CommandContext, type OperationContext, defineCommand, isDemoLoad } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import { emit } from '../../../kernel/notifications';
import { publish } from '../../../kernel/outbox';
import { people } from '../../../kernel/people-port';
import { cancel, schedule } from '../../../kernel/scheduler';
import { Instant, LocalDate, TimeZone } from '../../../kernel/time';
import { type Condition, CONDITIONS, type ReturnReason, stateOnReturn } from './domain/model';
import { languageFor, renderReceipt } from './domain/documents';
import { noPermission, notFound, refuse } from './errors';
import { returnRecorded } from './events';
import { authorizeHolder, legalEntityFacts } from './holders';
import { findAsset, findAssetType, setAssetState } from './inventory';
import { type CustodyRow, custodySubject, findCustody, findDelivery, writeDelivery } from './deliveries';
import { ASSETS_MANAGE, ASSETS_REQUEST, CUSTODY_RETENTION, DOCUMENT_TYPES, assetKind, assetsToday, returnDueKind, returnKind } from './kinds';
import { custodiansOf, queueItemType, returnDueType, returnPendingType } from './notices';
import { assetsCustody, assetsReturn, assetsReturnDue } from './schema';
import { settingsOf } from './settings';
import { actorId, noticeSubject, text } from './shared';
import { returnGraceWork } from './work-kinds';

export type ReturnRow = typeof assetsReturn.$inferSelect;
export type ReturnDueRow = typeof assetsReturnDue.$inferSelect;

export const returnDueSubject = (row: Pick<ReturnDueRow, 'id' | 'personId' | 'relationshipId' | 'legalEntityId'>) => ({
  kind: returnDueKind,
  id: row.id,
  personId: row.personId,
  employmentRelationshipId: row.relationshipId,
  legalEntityId: row.legalEntityId,
});

export interface RecordReturnInput {
  readonly custodyId: Id;
  readonly condition?: Condition | null;
  readonly reason?: 'returned' | 'recatalogued';
  /** For a quantity-tracked Custody, how many came back; default all. */
  readonly quantity?: number | null;
  readonly notes?: string | null;
  readonly evidenceDocumentIds?: readonly Id[];
  readonly inspectorPersonId?: Id | null;
  /** When it was received; default now. */
  readonly receivedAt?: Instant | null;
}

/**
 * Writes one Return (immutable), closes or reduces its Custody, puts the Asset back, closes the
 * return-due lines and issues the receipt; with the audit events and the event. The caller has
 * checked the Host Permission. `reason` other than `returned` is for the occurrence and carry-over
 * paths, where nothing may have come back (`condition` is then `null`).
 */
export async function writeReturn(ctx: CommandContext, input: {
  custodyId: Id;
  condition: Condition | null;
  quantity?: number | null;
  notes?: string | null;
  evidenceDocumentIds?: readonly Id[];
  inspectorPersonId?: Id | null;
  receivedAt?: Instant | null;
  reason: ReturnReason;
  receipt?: boolean;
  ids?: { return?: Id; receipt?: Id };
  /** The caller's own command already authorised it (the occurrence path, the demo seed). */
  authorized?: boolean;
}): Promise<{ returnRow: ReturnRow; custody: CustodyRow; closed: boolean }> {
  const custody = await findCustody(ctx, input.custodyId, { lock: true });
  if (!input.authorized) await authorizeHolder(ctx, ASSETS_MANAGE, custody);
  if (custody.state !== 'open') throw refuse('domain_rule_violated', 'custody_closed');
  if (input.condition !== null && !(CONDITIONS as readonly string[]).includes(input.condition)) throw refuse('invalid_input', 'condition_invalid', ['condition']);
  const quantity = input.quantity ?? custody.quantity;
  if (!Number.isInteger(quantity) || quantity < 1 || quantity > custody.quantity) throw refuse('invalid_input', 'quantity_invalid', ['quantity']);
  if (custody.assetId !== null && quantity !== 1) throw refuse('invalid_input', 'quantity_invalid', ['quantity']);
  const receivedAt = input.receivedAt ?? ctx.clock.now();
  if (Instant.isAfter(receivedAt, ctx.clock.now())) throw refuse('invalid_input', 'received_in_future', ['receivedAt']);
  const closed = quantity === custody.quantity;
  const type = await findAssetType(ctx, custody.assetTypeId);

  let receiptDocumentId: Id | null = null;
  if (input.receipt !== false && input.reason === 'returned' && custody.relationshipId !== null && custody.personId !== null) {
    const entity = await legalEntityFacts(ctx, custody.legalEntityId);
    const names = await people(ctx).displayNames(ctx, { personIds: [custody.personId], purpose: 'legal' });
    const assetRow = custody.assetId ? await findAsset(ctx, custody.assetId) : null;
    const date = Instant.inZone(receivedAt, TimeZone.utc).date;
    const html = renderReceipt({
      language: languageFor(entity.country),
      holderName: names.get(custody.personId) ?? '',
      legalEntityName: entity.name,
      date,
      receivedBy: ctx.actor.kind === 'user' ? ctx.actor.name : '',
      reason: input.reason,
      items: [{ type: type.name, tag: assetRow?.tag ?? null, serialNumber: assetRow?.serialNumber ?? null, model: assetRow?.model ?? null, quantity, accessories: custody.accessories, condition: input.condition ?? 'incomplete' }],
      notes: text(input.notes),
    });
    // The equipment seed has already checked that this is a demo load in a marked Organization.
    // Ordinary Returns still need the caller's document-management Grant over the holder.
    const store = input.authorized && isDemoLoad(ctx.operation)
      ? storeDocumentFor
      : storeDocument;
    const document = await store(ctx, {
      type: DOCUMENT_TYPES.receipt,
      relationshipId: custody.relationshipId,
      legalEntityId: custody.legalEntityId,
      subject: { kind: returnKind, id: custody.id },
      dataClass: 'employment',
      retentionRule: CUSTODY_RETENTION,
      file: { name: `return-receipt-${date}.html`, bytes: new TextEncoder().encode(html), generated: 'text/html' },
      ...(input.ids?.receipt ? { id: input.ids.receipt } : {}),
    });
    receiptDocumentId = document.id;
  }

  const [returnRow] = await ctx.tx.insert(assetsReturn).values({
    organizationId: ctx.organization.id,
    ...(input.ids?.return ? { id: input.ids.return } : {}),
    custodyId: custody.id,
    relationshipId: custody.relationshipId,
    legalEntityId: custody.legalEntityId,
    receivedAt,
    condition: input.condition,
    quantity,
    notes: text(input.notes),
    evidenceDocumentIds: [...new Set(input.evidenceDocumentIds ?? [])],
    receiptDocumentId,
    reason: input.reason,
    receivedBy: actorId(ctx),
    inspectorPersonId: input.inspectorPersonId ?? null,
  }).returning();
  const [updated] = await ctx.tx.update(assetsCustody).set(closed
    ? { state: 'closed', closedAt: receivedAt, version: custody.version + 1 }
    : { quantity: custody.quantity - quantity, version: custody.version + 1 })
    .where(and(eq(assetsCustody.organizationId, ctx.organization.id), eq(assetsCustody.id, custody.id))).returning();

  if (custody.assetId !== null && input.reason === 'recatalogued') {
    const assetRow = await findAsset(ctx, custody.assetId, { lock: true });
    await setAssetState(ctx, assetRow, 'retired', { retiredAt: receivedAt });
    await recordAuditEvent(ctx, { action: 'assets.asset.retired', subject: { kind: assetKind, id: assetRow.id, legalEntityId: assetRow.legalEntityId } });
  }
  else if (custody.assetId !== null && input.reason !== 'written_off' && input.reason !== 'transferred') {
    const assetRow = await findAsset(ctx, custody.assetId, { lock: true });
    if (assetRow.state === 'in_custody') await setAssetState(ctx, assetRow, input.condition ? stateOnReturn(input.condition) : 'available');
  }
  if (closed) {
    const dues = await ctx.tx.select().from(assetsReturnDue)
      .where(and(eq(assetsReturnDue.organizationId, ctx.organization.id), eq(assetsReturnDue.custodyId, custody.id), inArray(assetsReturnDue.state, ['open', 'dispatched'])));
    for (const due of dues) {
      await ctx.tx.update(assetsReturnDue).set({ state: input.reason === 'recatalogued' ? 'cancelled' : 'received', returnId: returnRow!.id, version: due.version + 1 })
        .where(and(eq(assetsReturnDue.organizationId, ctx.organization.id), eq(assetsReturnDue.id, due.id)));
      await cancel(ctx, returnGraceWork, { key: graceKey(due.id) });
    }
  }
  await recordAuditEvent(ctx, {
    action: 'assets.return.recorded',
    subject: custodySubject(custody),
    changes: [
      { table: assetsReturn, id: returnRow!.id, fields: [{ column: assetsReturn.condition, to: input.condition }, { column: assetsReturn.reason, to: input.reason }, { column: assetsReturn.quantity, to: quantity }] },
      { table: assetsCustody, id: custody.id, fields: [{ column: assetsCustody.state, from: custody.state, to: updated!.state }] },
    ],
  });
  await publish(ctx, returnRecorded, {
    subject: { kind: returnKind, id: returnRow!.id },
    legalEntityId: custody.legalEntityId,
    data: { returnId: returnRow!.id, custodyId: custody.id, relationshipId: custody.relationshipId, condition: input.condition, reason: input.reason, custodyClosed: closed },
  });
  return { returnRow: returnRow!, custody: updated!, closed };
}

export const recordReturn = defineCommand('assets.recordReturn', async (ctx, input: RecordReturnInput) => {
  if (!ctx.can(ASSETS_MANAGE)) throw noPermission(ASSETS_MANAGE);
  if (input.reason === 'recatalogued') {
    const custody = await findCustody(ctx, input.custodyId, { lock: true });
    await authorizeHolder(ctx, ASSETS_MANAGE, custody);
    const delivery = await findDelivery(ctx, custody.deliveryId);
    const written = await writeReturn(ctx, { custodyId: custody.id, notes: input.notes, reason: 'recatalogued', condition: null, receipt: false, authorized: true });
    return { returnId: written.returnRow.id, receiptDocumentId: null, custodyClosed: true, originalDeliveredAt: delivery.deliveredAt };
  }
  if (!input.condition) throw refuse('invalid_input', 'condition_required', ['condition']);
  const written = await writeReturn(ctx, { ...input, condition: input.condition, reason: 'returned' });
  return { returnId: written.returnRow.id, receiptDocumentId: written.returnRow.receiptDocumentId, custodyClosed: written.closed };
});

/**
 * Carries a Custody over to another relationship of the same Person (a transfer between Legal
 * Entities, ADR 0084): the old one closes as `transferred`, a new Delivery opens under the new
 * relationship with a new term. A person confirms it; it never happens by itself.
 */
export const carryOver = defineCommand('assets.carryOver', async (ctx, input: { custodyId: Id; toRelationshipId: Id; expectedReturn?: LocalDate | null }): Promise<{ deliveryId: Id; custodyId: Id }> => {
  if (!ctx.can(ASSETS_MANAGE)) throw noPermission(ASSETS_MANAGE);
  const custody = await findCustody(ctx, input.custodyId);
  if (custody.relationshipId === null || custody.personId === null) throw refuse('domain_rule_violated', 'carry_over_needs_relationship');
  if (custody.relationshipId === input.toRelationshipId) throw refuse('invalid_input', 'carry_over_same_relationship', ['toRelationshipId']);
  const target = await people(ctx).employment(ctx, { relationshipId: input.toRelationshipId });
  const samePerson = target ? target.personId === custody.personId : false;
  if (!samePerson) {
    const others = await people(ctx).relationshipsOf(ctx, { personId: custody.personId, on: assetsToday(ctx) });
    if (!others.some(other => other.relationshipId === input.toRelationshipId)) throw refuse('invalid_input', 'carry_over_other_person', ['toRelationshipId']);
  }
  await writeReturn(ctx, { custodyId: custody.id, condition: custody.conditionOut, reason: 'transferred', receipt: false });
  if (custody.assetId) {
    const assetRow = await findAsset(ctx, custody.assetId, { lock: true });
    await setAssetState(ctx, assetRow, 'available');
  }
  const delivered = await writeDelivery(ctx, {
    holder: { kind: 'relationship', relationshipId: input.toRelationshipId },
    lines: [{
      assetId: custody.assetId,
      assetTypeId: custody.assetTypeId,
      quantity: custody.quantity,
      conditionOut: custody.conditionOut,
      accessories: custody.accessories,
      expectedReturn: input.expectedReturn ?? null,
    }],
    place: null,
    carriedFrom: new Map([[0, custody.id]]),
  });
  return { deliveryId: delivered.deliveryId, custodyId: delivered.custodyIds[0]! };
});

// ---------------------------------------------------------------------------------------------
// Return-due lines

const graceKey = (returnDueId: Id) => `return-grace:${returnDueId}`;

export async function findReturnDue(ctx: OperationContext, id: Id, options: { lock?: boolean } = {}): Promise<ReturnDueRow> {
  const query = ctx.tx.select().from(assetsReturnDue).where(and(eq(assetsReturnDue.organizationId, ctx.organization.id), eq(assetsReturnDue.id, id)));
  const [row] = options.lock ? await query.for('update') : await query;
  if (!row) throw notFound('return_due');
  return row;
}

/**
 * Opens one return-due line per open, returnable Custody of a relationship, due on `dueOn`, sets
 * the Custody's expected return, schedules the grace check, and tells the holder, the Custodians and
 * the manager (only that a return is pending). Lines already open for a Custody are kept.
 */
export async function openReturnsDue(ctx: CommandContext, input: { relationshipId: Id; dueOn: LocalDate; journeyRef?: string | null; custodyIds?: readonly Id[]; includeExisting?: boolean }): Promise<ReturnDueRow[]> {
  const custodies = await ctx.tx.select().from(assetsCustody)
    .where(and(
      eq(assetsCustody.organizationId, ctx.organization.id),
      eq(assetsCustody.relationshipId, input.relationshipId),
      eq(assetsCustody.state, 'open'),
      ...(input.custodyIds ? [inArray(assetsCustody.id, [...input.custodyIds])] : []),
    )).orderBy(assetsCustody.id).for('update');
  const opened: ReturnDueRow[] = [];
  const linked: ReturnDueRow[] = [];
  const { graceDays } = await settingsOf(ctx);
  for (const custody of custodies) {
    const type = await findAssetType(ctx, custody.assetTypeId);
    if (!type.returnable || custody.personId === null) continue;
    const [existing] = await ctx.tx.select().from(assetsReturnDue)
      .where(and(eq(assetsReturnDue.organizationId, ctx.organization.id), eq(assetsReturnDue.custodyId, custody.id), inArray(assetsReturnDue.state, ['open', 'dispatched'])));
    if (existing) {
      if (input.includeExisting) linked.push(existing);
      continue;
    }
    const [row] = await ctx.tx.insert(assetsReturnDue).values({
      organizationId: ctx.organization.id,
      custodyId: custody.id,
      relationshipId: input.relationshipId,
      personId: custody.personId,
      legalEntityId: custody.legalEntityId,
      dueOn: input.dueOn,
      state: 'open',
      journeyRef: input.journeyRef ?? null,
    }).returning();
    await ctx.tx.update(assetsCustody).set({ expectedReturn: input.dueOn, version: custody.version + 1 })
      .where(and(eq(assetsCustody.organizationId, ctx.organization.id), eq(assetsCustody.id, custody.id)));
    await schedule(ctx, returnGraceWork, {
      subject: { kind: returnDueKind, id: row!.id },
      key: graceKey(row!.id),
      due: { date: LocalDate.addDays(input.dueOn, graceDays + 1), timeZone: TimeZone.utc },
      payload: { returnDueId: row!.id },
    });
    await recordAuditEvent(ctx, {
      action: 'assets.return_due.opened',
      subject: returnDueSubject(row!),
      changes: [{ table: assetsReturnDue, id: row!.id, fields: [{ column: assetsReturnDue.dueOn, to: input.dueOn }] }],
    });
    opened.push(row!);
  }
  if (opened.length > 0) {
    const first = opened[0]!;
    await emit(ctx, { type: returnDueType, recipients: [{ personId: first.personId }], subject: noticeSubject(returnDueSubject(first)), params: { dueOn: input.dueOn }, key: `assets.return_due:${first.id}` });
    const custodians = await custodiansOf(ctx, { legalEntityId: first.legalEntityId, relationshipId: first.relationshipId });
    if (custodians.length > 0) await emit(ctx, { type: queueItemType, recipients: custodians, subject: noticeSubject(returnDueSubject(first)), params: { section: 'returns' }, key: `assets.returns:${first.id}` });
    const manager = await people(ctx).managerOf(ctx, { relationshipId: input.relationshipId, on: assetsToday(ctx) });
    if (manager.relationshipId) {
      const facts = await people(ctx).employment(ctx, { relationshipId: manager.relationshipId });
      if (facts) await emit(ctx, { type: returnPendingType, recipients: [{ personId: facts.personId }], subject: noticeSubject(returnDueSubject(first)), key: `assets.return_pending:${first.id}` });
    }
  }
  return [...opened, ...linked];
}

/** Cancels the open return-due lines of a Journey Action run (the Journey was cancelled). */
export async function cancelReturnsDue(ctx: CommandContext, journeyRef: string): Promise<number> {
  const rows = await ctx.tx.select().from(assetsReturnDue)
    .where(and(eq(assetsReturnDue.organizationId, ctx.organization.id), eq(assetsReturnDue.journeyRef, journeyRef), inArray(assetsReturnDue.state, ['open', 'dispatched'])));
  for (const row of rows) {
    await ctx.tx.update(assetsReturnDue).set({ state: 'cancelled', version: row.version + 1 })
      .where(and(eq(assetsReturnDue.organizationId, ctx.organization.id), eq(assetsReturnDue.id, row.id)));
    await cancel(ctx, returnGraceWork, { key: graceKey(row.id) });
    await recordAuditEvent(ctx, { action: 'assets.return_due.cancelled', subject: returnDueSubject(row) });
  }
  return rows.length;
}

/** A Custodian opens the return of chosen Custodies by hand (a move, a replacement). */
export const requestReturn = defineCommand('assets.requestReturn', async (ctx, input: { relationshipId: Id; custodyIds: readonly Id[]; dueOn: LocalDate }): Promise<{ ids: Id[] }> => {
  if (!ctx.can(ASSETS_MANAGE)) throw noPermission(ASSETS_MANAGE);
  if (input.custodyIds.length === 0) throw refuse('invalid_input', 'custodies_required', ['custodyIds']);
  const custody = await findCustody(ctx, input.custodyIds[0]!);
  await authorizeHolder(ctx, ASSETS_MANAGE, custody);
  const rows = await openReturnsDue(ctx, input);
  return { ids: rows.map(row => row.id) };
});

/** The holder records sending an item back (a remote worker), with the carrier's tracking reference. */
export const recordDispatch = defineCommand('assets.recordDispatch', async (ctx, input: { returnDueId: Id; trackingReference: string }): Promise<{ id: Id; version: number }> => {
  const row = await findReturnDue(ctx, input.returnDueId, { lock: true });
  ctx.expectVersion(row.version);
  const self = (await linkedPersonOf(ctx)) === row.personId;
  await authorizeHolder(ctx, self ? ASSETS_REQUEST : ASSETS_MANAGE, row);
  if (row.state !== 'open') throw refuse('domain_rule_violated', 'return_due_closed');
  const tracking = text(input.trackingReference);
  if (tracking === null) throw refuse('invalid_input', 'tracking_required', ['trackingReference']);
  const [updated] = await ctx.tx.update(assetsReturnDue).set({ state: 'dispatched', dispatchedAt: ctx.clock.now(), trackingReference: tracking, version: row.version + 1 })
    .where(and(eq(assetsReturnDue.organizationId, ctx.organization.id), eq(assetsReturnDue.id, row.id))).returning();
  await recordAuditEvent(ctx, {
    action: 'assets.return_due.dispatched',
    subject: returnDueSubject(row),
    changes: [{ table: assetsReturnDue, id: row.id, fields: [{ column: assetsReturnDue.state, from: row.state, to: 'dispatched' }, assetsReturnDue.trackingReference] }],
  });
  return { id: updated!.id, version: updated!.version };
});

/** Takes a return line to oneself in the queue. */
export const claimReturnDue = defineCommand('assets.claimReturnDue', async (ctx, input: { returnDueId: Id }): Promise<{ id: Id; version: number }> => {
  if (!ctx.can(ASSETS_MANAGE)) throw noPermission(ASSETS_MANAGE);
  const row = await findReturnDue(ctx, input.returnDueId, { lock: true });
  await authorizeHolder(ctx, ASSETS_MANAGE, row);
  const [updated] = await ctx.tx.update(assetsReturnDue).set({ claimedBy: actorId(ctx), version: row.version + 1 })
    .where(and(eq(assetsReturnDue.organizationId, ctx.organization.id), eq(assetsReturnDue.id, row.id))).returning();
  await recordAuditEvent(ctx, { action: 'assets.return_due.claimed', subject: returnDueSubject(row) });
  return { id: updated!.id, version: updated!.version };
});

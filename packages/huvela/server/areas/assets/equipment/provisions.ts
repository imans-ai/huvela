/**
 * Provision lines: what a Custodian must provide to a relationship, one line per Asset Type, from a
 * Kit (the `assets.provide_equipment` Journey Action), an approved Asset Request, or by hand. A
 * line is `planned`, `reserved` (an Asset of its type is picked and held until a date), `delivered`
 * (a Delivery used it) or `waived` with a reason. Reserving, delivering and (for Work Access)
 * activating are different moments; a reservation that runs out frees the Asset.
 *
 * Every write about the line's relationship goes through the access module with
 * `huvela.assets.manage`; a line can be claimed in the queue and keeps who acted.
 */
import { and, eq, inArray } from 'drizzle-orm';
import { recordAuditEvent } from '../../../kernel/audit';
import { type CommandContext, type OperationContext, defineCommand } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import { emit } from '../../../kernel/notifications';
import { cancel, schedule } from '../../../kernel/scheduler';
import { LocalDate, TimeZone } from '../../../kernel/time';
import { RESERVATION_DAYS, type ProvisionOrigin, canReserve } from './domain/model';
import { noPermission, notFound, refuse } from './errors';
import { authorizeHolder, relationshipAnchors } from './holders';
import { findAsset, findAssetType, setAssetState } from './inventory';
import { ASSETS_MANAGE, assetKind, assetsToday, provisionKind } from './kinds';
import { custodiansOf, queueItemType } from './notices';
import { assetsProvision } from './schema';
import { actorId, noticeSubject, text } from './shared';
import { reservationExpiryWork } from './work-kinds';

export type ProvisionRow = typeof assetsProvision.$inferSelect;

export const provisionSubject = (row: Pick<ProvisionRow, 'id' | 'personId' | 'relationshipId' | 'legalEntityId'>) => ({
  kind: provisionKind,
  id: row.id,
  personId: row.personId,
  employmentRelationshipId: row.relationshipId,
  legalEntityId: row.legalEntityId,
});

/** The Provision line, or `not_found`; with `lock`, locked until the command commits. */
export async function findProvision(ctx: OperationContext, id: Id, options: { lock?: boolean } = {}): Promise<ProvisionRow> {
  const query = ctx.tx.select().from(assetsProvision).where(and(eq(assetsProvision.organizationId, ctx.organization.id), eq(assetsProvision.id, id)));
  const [row] = options.lock ? await query.for('update') : await query;
  if (!row) throw notFound('provision');
  return row;
}

async function updateProvision(ctx: CommandContext, row: ProvisionRow, values: Partial<typeof assetsProvision.$inferInsert>): Promise<ProvisionRow> {
  const [updated] = await ctx.tx.update(assetsProvision).set({ ...values, actedBy: actorId(ctx), version: row.version + 1 })
    .where(and(eq(assetsProvision.organizationId, ctx.organization.id), eq(assetsProvision.id, row.id)))
    .returning();
  return updated!;
}

export interface ProvisionLineInput {
  readonly assetTypeId: Id;
  readonly quantity: number;
  readonly kitIds?: readonly Id[];
}

/**
 * Opens Provision lines for a relationship, tells its Custodians, and records the audit events. The
 * caller has authorised the write (the Journey Action runs as the Journey's command; an approved
 * request in the deciding transaction; the manual command below).
 */
export async function openProvisions(ctx: CommandContext, input: {
  relationshipId: Id;
  origin: ProvisionOrigin;
  lines: readonly ProvisionLineInput[];
  journeyRef?: string | null;
  requestId?: Id | null;
  ids?: readonly Id[];
}): Promise<ProvisionRow[]> {
  if (input.lines.length === 0) return [];
  const anchors = await relationshipAnchors(ctx, input.relationshipId, assetsToday(ctx));
  const rows: ProvisionRow[] = [];
  for (const [index, line] of input.lines.entries()) {
    const type = await findAssetType(ctx, line.assetTypeId);
    if (!Number.isInteger(line.quantity) || line.quantity < 1) throw refuse('invalid_input', 'quantity_invalid', ['lines', String(index), 'quantity']);
    const quantity = type.tracking === 'individual' ? 1 : line.quantity;
    const copies = type.tracking === 'individual' ? line.quantity : 1;
    for (let copy = 0; copy < copies; copy += 1) {
      const id = input.ids?.[rows.length];
      const [row] = await ctx.tx.insert(assetsProvision).values({
        organizationId: ctx.organization.id,
        ...(id ? { id } : {}),
        relationshipId: input.relationshipId,
        personId: anchors.personId,
        legalEntityId: anchors.legalEntityId,
        origin: input.origin,
        assetTypeId: type.id,
        quantity,
        kitIds: [...new Set(line.kitIds ?? [])],
        requestId: input.requestId ?? null,
        journeyRef: input.journeyRef ?? null,
        state: 'planned',
        actedBy: actorId(ctx),
      }).returning();
      rows.push(row!);
      await recordAuditEvent(ctx, {
        action: 'assets.provision.planned',
        subject: provisionSubject(row!),
        changes: [{ table: assetsProvision, id: row!.id, fields: [{ column: assetsProvision.assetTypeId, to: type.id }, { column: assetsProvision.origin, to: input.origin }] }],
      });
    }
  }
  const recipients = await custodiansOf(ctx, { legalEntityId: anchors.legalEntityId, relationshipId: input.relationshipId });
  if (recipients.length > 0) {
    await emit(ctx, {
      type: queueItemType,
      recipients,
      subject: noticeSubject(provisionSubject(rows[0]!)),
      params: { section: 'provide' },
      key: `assets.provide:${rows[0]!.id}`,
    });
  }
  return rows;
}

/** A Custodian adds a line by hand (a replacement outside a request, a forgotten item). */
export const addProvision = defineCommand('assets.addProvision', async (ctx, input: { relationshipId: Id; assetTypeId: Id; quantity: number }): Promise<{ ids: Id[] }> => {
  if (!ctx.can(ASSETS_MANAGE)) throw noPermission(ASSETS_MANAGE);
  const anchors = await relationshipAnchors(ctx, input.relationshipId, assetsToday(ctx));
  await authorizeHolder(ctx, ASSETS_MANAGE, { personId: anchors.personId, relationshipId: input.relationshipId, legalEntityId: anchors.legalEntityId });
  const rows = await openProvisions(ctx, { relationshipId: input.relationshipId, origin: 'manual', lines: [{ assetTypeId: input.assetTypeId, quantity: input.quantity }] });
  return { ids: rows.map(row => row.id) };
});

const reservationKey = (provisionId: Id) => `reservation:${provisionId}`;

/** Holds an available Asset of the line's type for it until `until` (default 30 days). */
export async function reserveAsset(ctx: CommandContext, input: { provisionId: Id; assetId: Id; until?: LocalDate | null; authorized?: boolean }): Promise<ProvisionRow> {
  const row = await findProvision(ctx, input.provisionId, { lock: true });
  if (!input.authorized) await authorizeHolder(ctx, ASSETS_MANAGE, row);
  if (row.state !== 'planned' && row.state !== 'reserved') throw refuse('domain_rule_violated', 'provision_closed');
  const assetRow = await findAsset(ctx, input.assetId, { lock: true });
  if (assetRow.assetTypeId !== row.assetTypeId) throw refuse('invalid_input', 'asset_wrong_type', ['assetId']);
  if (!canReserve(assetRow.state)) throw refuse('domain_rule_violated', 'asset_not_available', ['assetId']);
  if (row.assetId && row.assetId !== assetRow.id) {
    const previous = await findAsset(ctx, row.assetId, { lock: true });
    if (previous.state === 'reserved' && previous.reservedForProvisionId === row.id) await setAssetState(ctx, previous, 'available');
  }
  const today = assetsToday(ctx);
  const until = input.until ?? LocalDate.addDays(today, RESERVATION_DAYS);
  if (until < today) throw refuse('invalid_input', 'reservation_in_past', ['until']);
  await setAssetState(ctx, assetRow, 'reserved', { reservedForProvisionId: row.id });
  const updated = await updateProvision(ctx, row, { state: 'reserved', assetId: assetRow.id, reservedUntil: until });
  await schedule(ctx, reservationExpiryWork, {
    subject: { kind: provisionKind, id: row.id },
    key: reservationKey(row.id),
    due: { date: LocalDate.addDays(until, 1), timeZone: TimeZone.utc },
    payload: { provisionId: row.id },
  });
  await recordAuditEvent(ctx, {
    action: 'assets.provision.reserved',
    subject: provisionSubject(row),
    changes: [
      { table: assetsProvision, id: row.id, fields: [{ column: assetsProvision.state, from: row.state, to: 'reserved' }, { column: assetsProvision.assetId, to: assetRow.id }] },
    ],
  });
  await recordAuditEvent(ctx, { action: 'assets.asset.reserved', subject: { kind: assetKind, id: assetRow.id, legalEntityId: assetRow.legalEntityId } });
  return updated;
}

export const reserve = defineCommand('assets.reserve', async (ctx, input: { provisionId: Id; assetId: Id; until?: LocalDate | null }): Promise<{ id: Id; version: number }> => {
  if (!ctx.can(ASSETS_MANAGE)) throw noPermission(ASSETS_MANAGE);
  const row = await reserveAsset(ctx, input);
  return { id: row.id, version: row.version };
});

/** Frees the Asset a line holds, if it still holds one; the caller records its own audit event. */
async function release(ctx: CommandContext, row: ProvisionRow): Promise<void> {
  if (row.assetId === null) return;
  const held = await findAsset(ctx, row.assetId, { lock: true });
  if (held.state === 'reserved' && held.reservedForProvisionId === row.id) await setAssetState(ctx, held, 'available');
  await cancel(ctx, reservationExpiryWork, { key: reservationKey(row.id) });
}

/** Closes an open line without delivering it (not needed, held outside Huvela, superseded), with a reason. */
export async function waiveLine(ctx: CommandContext, input: { provisionId: Id; reason: string; authorized?: boolean }): Promise<ProvisionRow> {
  const reason = text(input.reason);
  if (reason === null) throw refuse('invalid_input', 'reason_required', ['reason']);
  const row = await findProvision(ctx, input.provisionId, { lock: true });
  if (!input.authorized) await authorizeHolder(ctx, ASSETS_MANAGE, row);
  if (row.state === 'delivered' || row.state === 'waived') throw refuse('domain_rule_violated', 'provision_closed');
  await release(ctx, row);
  const updated = await updateProvision(ctx, row, { state: 'waived', waivedReason: reason, assetId: null, reservedUntil: null });
  await recordAuditEvent(ctx, {
    action: 'assets.provision.waived',
    subject: provisionSubject(row),
    reason,
    changes: [{ table: assetsProvision, id: row.id, fields: [{ column: assetsProvision.state, from: row.state, to: 'waived' }] }],
  });
  return updated;
}

export const waiveProvision = defineCommand('assets.waiveProvision', async (ctx, input: { provisionId: Id; reason: string }): Promise<{ id: Id; version: number }> => {
  if (!ctx.can(ASSETS_MANAGE)) throw noPermission(ASSETS_MANAGE);
  const row = await waiveLine(ctx, input);
  return { id: row.id, version: row.version };
});

/** Marks lines delivered by a Delivery; the Delivery's own command records the audit event. */
export async function markDelivered(ctx: CommandContext, provisionIds: readonly Id[], deliveryId: Id, assetsByProvision: ReadonlyMap<Id, Id | null>): Promise<void> {
  if (provisionIds.length === 0) return;
  const rows = await ctx.tx.select().from(assetsProvision)
    .where(and(eq(assetsProvision.organizationId, ctx.organization.id), inArray(assetsProvision.id, [...provisionIds])))
    .for('update');
  for (const row of rows) {
    if (row.state === 'delivered' || row.state === 'waived') throw refuse('domain_rule_violated', 'provision_closed');
    await updateProvision(ctx, row, { state: 'delivered', deliveryId, assetId: assetsByProvision.get(row.id) ?? row.assetId, reservedUntil: null });
    await cancel(ctx, reservationExpiryWork, { key: reservationKey(row.id) });
  }
}

/** Takes a queue line to oneself, so others see who is on it. */
export const claimProvision = defineCommand('assets.claimProvision', async (ctx, input: { provisionId: Id }): Promise<{ id: Id; version: number }> => {
  if (!ctx.can(ASSETS_MANAGE)) throw noPermission(ASSETS_MANAGE);
  const row = await findProvision(ctx, input.provisionId, { lock: true });
  await authorizeHolder(ctx, ASSETS_MANAGE, row);
  const [updated] = await ctx.tx.update(assetsProvision).set({ claimedBy: actorId(ctx), version: row.version + 1 })
    .where(and(eq(assetsProvision.organizationId, ctx.organization.id), eq(assetsProvision.id, row.id))).returning();
  await recordAuditEvent(ctx, { action: 'assets.provision.claimed', subject: provisionSubject(row) });
  return { id: updated!.id, version: updated!.version };
});

/** The due work: a reservation past its date frees the Asset and puts the line back to planned. */
export async function onReservationExpiry(ctx: CommandContext, provisionId: Id): Promise<void> {
  const row = await findProvision(ctx, provisionId, { lock: true }).catch(() => null);
  if (!row || row.state !== 'reserved' || row.reservedUntil === null || row.reservedUntil >= assetsToday(ctx)) return;
  await release(ctx, row);
  await updateProvision(ctx, row, { state: 'planned', assetId: null, reservedUntil: null });
  await recordAuditEvent(ctx, {
    action: 'assets.provision.reservation_expired',
    subject: provisionSubject(row),
    changes: [{ table: assetsProvision, id: row.id, fields: [{ column: assetsProvision.state, from: 'reserved', to: 'planned' }] }],
  });
}

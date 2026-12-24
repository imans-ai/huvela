import { and, asc, eq, inArray, sql } from 'drizzle-orm';
import { authorize } from '../../../kernel/access';
import { type Identified, requireIdentifiedWorker } from '../../../kernel/devices';
import { acceptanceStatus } from '../../../kernel/documents';
import { HuvelaError } from '../../../kernel/errors';
import { defineCommand, type OperationContext } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import { relationshipFacts } from '../../../kernel/people-port';
import type { LocalDate } from '../../../kernel/time';
import { readCustodies } from './custodies';
import { deliveriesOf, findCustody, recordDelivery, type DeliveryLineInput } from './deliveries';
import { CONDITIONS } from './domain/model';
import { notFound, refuse } from './errors';
import { authorizeHolder } from './holders';
import { equipmentHoldingLabel } from './journeys';
import { ASSETS_MANAGE, SELF_USE, assetsToday } from './kinds';
import { resolveKitFor } from './kits';
import { writeOccurrence } from './occurrences';
import { assetsAsset, assetsCustody, assetsKit, assetsOccurrence, assetsProvision, assetsRequest, assetsReturn, assetsType } from './schema';
import { itemLabels } from './views';

interface Subject { relationshipId: Id; asOf: LocalDate }
interface Pick {
  key: string;
  label: string;
  reason: 'kit' | 'replacement' | 'requested';
  typeId: Id;
  provisionId: Id | null;
  reservedId: Id | null;
  quantity: number;
  individual: boolean;
  kind: 'asset' | 'uniform';
}

const conditions = CONDITIONS.map(value => ({ value, labelKey: `huvela.assets.equipment.conditions.${value}` }));

async function picks(ctx: OperationContext, input: Subject) {
  const { relationshipId, asOf } = input;
  const organizationId = ctx.organization.id;
  const [anchors] = await relationshipFacts(ctx, { relationshipIds: [relationshipId], on: asOf });
  if (!anchors) return { allowed: false, options: [], picks: [] };
  let allowed = false;
  if (ctx.can(ASSETS_MANAGE)) {
    try {
      await authorizeHolder(ctx, ASSETS_MANAGE, anchors);
      allowed = true;
    }
    catch (error) {
      if (!(error instanceof HuvelaError) || !['no_access', 'no_permission'].includes(error.code)) throw error;
    }
  }

  // The counter has already authorized the relationship. Without Assets coverage, use
  // these facts only for a count, and never read inventory identifiers for the caller.
  const [activeKit, provisions, held] = await Promise.all([
    ctx.tx.select({ id: assetsKit.id }).from(assetsKit).where(and(eq(assetsKit.organizationId, organizationId), eq(assetsKit.active, true))).limit(1),
    ctx.tx.select({ provision: assetsProvision, replaces: assetsRequest.replacesCustodyId }).from(assetsProvision).leftJoin(assetsRequest, and(eq(assetsRequest.organizationId, organizationId), eq(assetsRequest.id, assetsProvision.requestId)))
      .where(and(eq(assetsProvision.organizationId, organizationId), eq(assetsProvision.relationshipId, relationshipId), inArray(assetsProvision.state, ['planned', 'reserved', 'waived']))).orderBy(asc(assetsProvision.id)),
    ctx.tx.select({ typeId: assetsCustody.assetTypeId, quantity: assetsCustody.quantity }).from(assetsCustody)
      .where(and(eq(assetsCustody.organizationId, organizationId), eq(assetsCustody.relationshipId, relationshipId), eq(assetsCustody.state, 'open'))),
  ]);
  const kit = activeKit.length ? await resolveKitFor(ctx, { relationshipId, date: asOf }) : null;
  const kitLines = kit?.lines.flatMap(line => line.kind === 'asset_type' && !line.unresolved ? [line] : []) ?? [];
  const typeIds = [...new Set([...provisions.map(({ provision }) => provision.assetTypeId), ...kitLines.map(row => row.assetTypeId)])];
  if (!typeIds.length) return { allowed, options: [], picks: [] };
  const types = new Map((await ctx.tx.select().from(assetsType).where(and(eq(assetsType.organizationId, organizationId), inArray(assetsType.id, typeIds))))
    .map(row => [row.id, row]));
  const result: Pick[] = [];
  const covered = new Map<Id, number>();
  for (const row of held) covered.set(row.typeId, (covered.get(row.typeId) ?? 0) + row.quantity);
  for (const { provision: row, replaces } of provisions) {
    const type = types.get(row.assetTypeId);
    if (!type?.active) continue;
    if (row.state !== 'waived' || row.origin === 'kit') covered.set(type.id, (covered.get(type.id) ?? 0) + row.quantity);
    if (row.state === 'waived') continue;
    result.push({ key: row.id, label: type.name, reason: row.origin === 'kit' ? 'kit' : replaces ? 'replacement' : 'requested', typeId: type.id,
      provisionId: row.id, reservedId: row.assetId, quantity: row.quantity, individual: type.tracking === 'individual', kind: type.code === 'uniform' ? 'uniform' : 'asset' });
  }
  for (const row of kitLines) {
    const type = types.get(row.assetTypeId);
    if (!type?.active) continue;
    const missing = row.quantity - (covered.get(type.id) ?? 0);
    if (missing < 1) continue;
    const individual = type.tracking === 'individual';
    for (let index = 0; index < (individual ? missing : 1); index += 1) {
      result.push({ key: `kit:${type.id}:${index}`, label: type.name, reason: 'kit', typeId: type.id, provisionId: null,
        reservedId: null, quantity: individual ? 1 : missing, individual, kind: type.code === 'uniform' ? 'uniform' : 'asset' });
    }
  }
  const individualTypes = [...new Set(result.filter(row => row.individual).map(row => row.typeId))];
  const options = allowed && individualTypes.length
    ? await ctx.tx.select({
        id: assetsAsset.id, tag: assetsAsset.tag, typeId: assetsAsset.assetTypeId, state: assetsAsset.state,
      }).from(assetsAsset).where(and(eq(assetsAsset.organizationId, organizationId), eq(assetsAsset.legalEntityId, anchors.legalEntityId),
        inArray(assetsAsset.assetTypeId, individualTypes), inArray(assetsAsset.state, ['available', 'reserved']))).orderBy(asc(assetsAsset.tag))
    : [];
  return { allowed, picks: result, options };
}

function choices(pick: Pick, options: Awaited<ReturnType<typeof picks>>['options']) {
  return pick.individual ? options.filter(row => row.typeId === pick.typeId && (pick.reservedId ? row.id === pick.reservedId : row.state === 'available')) : [];
}

export async function equipmentDueFor(ctx: OperationContext, input: Subject) {
  const due = await picks(ctx, input);
  if (!due.allowed) return { lines: [], elsewhere: due.picks.length };
  const lines = due.picks.flatMap((pick) => {
    const options = choices(pick, due.options).map(row => ({ id: row.id, label: row.tag }));
    return pick.individual && !options.length ? [] : [{ key: pick.key, label: pick.label, kind: pick.kind, reason: pick.reason, options, quantity: pick.quantity, conditions }];
  });
  return { lines, elsewhere: due.picks.length - lines.length };
}

export const deliverAtCounter = defineCommand('assets.deliverAtCounter', async (ctx, input: Subject & {
  place: string;
  selections: readonly { key: string; optionId?: Id; quantity: number; condition?: string }[];
}) => {
  const key = `huvela.assets.counter:${ctx.organization.id}:${input.relationshipId}`;
  await ctx.tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${key}, 0))`);
  const due = await picks(ctx, input);
  if (!due.allowed) throw new HuvelaError('no_access', { message: 'Assets counter grant required' });
  const chosen: Pick[] = [];
  const seen = new Set<string>();
  const lines = input.selections.map((selection): DeliveryLineInput => {
    const pick = due.picks.find(row => row.key === selection.key);
    if (!pick || seen.has(selection.key) || (pick.individual && !choices(pick, due.options).some(row => row.id === selection.optionId))) {
      throw new HuvelaError('version_conflict', { message: 'Assets pick list changed' });
    }
    seen.add(selection.key);
    if (selection.quantity !== pick.quantity || (!pick.individual && selection.optionId)) throw refuse('invalid_input', 'quantity_invalid', ['quantity']);
    const conditionOut = CONDITIONS.find(value => value === selection.condition);
    if (!conditionOut) throw refuse('invalid_input', 'condition_invalid', ['condition']);
    chosen.push(pick);
    return { provisionId: pick.provisionId, assetId: selection.optionId, assetTypeId: pick.typeId, quantity: selection.quantity, conditionOut };
  });
  const delivery = await recordDelivery(ctx, { holder: { kind: 'relationship', relationshipId: input.relationshipId }, place: input.place, lines, acknowledgeReceipt: true });
  return delivery.custodyIds.map((ownerRef, index) => {
    const pick = chosen[index]!;
    return { ownerRef, kind: pick.kind, label: pick.label, quantity: pick.quantity, acceptanceId: delivery.termRequestId };
  });
});

export async function equipmentHeldFor(ctx: OperationContext, input: Subject) {
  const rows = await readCustodies(ctx, { capability: SELF_USE, selfOnly: true, where: [eq(assetsCustody.relationshipId, input.relationshipId), eq(assetsCustody.state, 'open')] });
  const labels = await itemLabels(ctx, { assetTypeIds: rows.map(row => row.assetTypeId), assetIds: rows.flatMap(row => row.assetId ? [row.assetId] : []) });
  const deliveries = await deliveriesOf(ctx, rows.map(row => row.deliveryId));
  return Promise.all(rows.map(async (row) => {
    const requestId = deliveries.get(row.deliveryId)?.termRequestId ?? null;
    const acceptanceId = requestId && (await acceptanceStatus(ctx, { requestId })).state === 'pending' ? requestId : null;
    return { ownerRef: row.id, kind: labels.types.get(row.assetTypeId)?.code === 'uniform' ? 'uniform' : 'asset', label: equipmentHoldingLabel(row, labels, false), quantity: row.quantity, acceptanceId };
  }));
}

/** Status-only projection for references on a sitting the coordinator has already authorized. */
export async function equipmentIssuanceStatuses(ctx: OperationContext, { relationshipId, ownerRefs }: Subject & { ownerRefs: readonly Id[] }) {
  if (!ownerRefs.length) return [];
  const organizationId = ctx.organization.id;
  const rows = await ctx.tx.select({ id: assetsCustody.id, state: assetsCustody.state }).from(assetsCustody)
    .where(and(eq(assetsCustody.organizationId, organizationId), eq(assetsCustody.relationshipId, relationshipId), inArray(assetsCustody.id, [...ownerRefs])));
  if (!rows.length) return [];
  const ids = rows.map(row => row.id);
  const [returns, disputes] = await Promise.all([
    ctx.tx.select({ id: assetsReturn.custodyId }).from(assetsReturn).where(and(eq(assetsReturn.organizationId, organizationId), inArray(assetsReturn.custodyId, ids), eq(assetsReturn.reason, 'recatalogued'))),
    ctx.tx.select({ id: assetsOccurrence.custodyId, outcome: assetsOccurrence.outcome }).from(assetsOccurrence)
      .where(and(eq(assetsOccurrence.organizationId, organizationId), inArray(assetsOccurrence.custodyId, ids), eq(assetsOccurrence.kind, 'not_received'))),
  ]);
  return rows.map(row => ({ ownerRef: row.id,
    withdrawn: row.state === 'closed' && (returns.some(entry => entry.id === row.id) || disputes.some(entry => entry.id === row.id && (entry.outcome === 'replace' || entry.outcome === 'write_off'))),
    disputed: disputes.some(entry => entry.id === row.id && entry.outcome === null),
  }));
}

export const disputeEquipmentReceipt = defineCommand('assets.disputeEquipmentReceipt', async (ctx, input: { ownerRef: Id; account: string; worker?: Identified }) => {
  const custody = await findCustody(ctx, input.ownerRef, { lock: true });
  if (input.worker) {
    requireIdentifiedWorker(ctx, input.worker);
    if (custody.personId !== input.worker.personId || custody.relationshipId !== input.worker.relationshipId) throw notFound('custody');
  }
  else {
    await authorize(ctx, { capability: SELF_USE, selfOnly: true, subject: custody, classes: ['employment'] });
  }
  const [existing] = await ctx.tx.select({ id: assetsOccurrence.id }).from(assetsOccurrence)
    .where(and(eq(assetsOccurrence.organizationId, ctx.organization.id), eq(assetsOccurrence.custodyId, custody.id), eq(assetsOccurrence.kind, 'not_received'))).limit(1);
  if (existing) throw new HuvelaError('version_conflict', { message: 'Receipt already disputed' });
  return writeOccurrence(ctx, { custodyId: custody.id, kind: 'not_received', description: input.account, occurredOn: assetsToday(ctx) });
});

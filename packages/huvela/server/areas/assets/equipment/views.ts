/**
 * The shapes the group's reads return, built from rows the access module already filtered: a
 * Custody with its item, term and return line; the labels of Asset Types and Assets in one pass.
 */
import { and, eq, inArray } from 'drizzle-orm';
import type { OperationContext } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import type { LocalDate } from '../../../kernel/time';
import { type Condition, type CustodyState, type HolderKind, type ReturnDueState, overdueDays } from './domain/model';
import { deliveriesOf, termSettled } from './deliveries';
import { assetsToday } from './kinds';
import { assetsAsset, assetsReturnDue, assetsType } from './schema';

/** The label facts of Asset Types and Assets, keyed by id. */
export async function itemLabels(ctx: OperationContext, input: { assetTypeIds: readonly Id[]; assetIds: readonly Id[] }): Promise<{
  types: Map<Id, { name: string; code: string; returnable: boolean }>;
  assets: Map<Id, { tag: string; serialNumber: string | null; model: string | null }>;
}> {
  const typeIds = [...new Set(input.assetTypeIds)];
  const assetIds = [...new Set(input.assetIds)];
  const types = typeIds.length === 0
    ? []
    : await ctx.tx.select({ id: assetsType.id, name: assetsType.name, code: assetsType.code, returnable: assetsType.returnable }).from(assetsType)
        .where(and(eq(assetsType.organizationId, ctx.organization.id), inArray(assetsType.id, typeIds)));
  const assetRows = assetIds.length === 0
    ? []
    : await ctx.tx.select({ id: assetsAsset.id, tag: assetsAsset.tag, serialNumber: assetsAsset.serialNumber, model: assetsAsset.model }).from(assetsAsset)
        .where(and(eq(assetsAsset.organizationId, ctx.organization.id), inArray(assetsAsset.id, assetIds)));
  return {
    types: new Map(types.map(row => [row.id, { name: row.name, code: row.code, returnable: row.returnable }])),
    assets: new Map(assetRows.map(row => [row.id, { tag: row.tag, serialNumber: row.serialNumber, model: row.model }])),
  };
}

export interface CustodyView {
  readonly id: Id;
  readonly deliveryId: Id;
  readonly holderKind: HolderKind;
  readonly relationshipId: Id | null;
  readonly workLocationId: Id | null;
  readonly assetId: Id | null;
  readonly assetTypeId: Id;
  readonly assetTypeName: string;
  readonly tag: string | null;
  readonly serialNumber: string | null;
  readonly model: string | null;
  readonly quantity: number;
  readonly conditionOut: Condition;
  readonly accessories: string | null;
  readonly expectedReturn: LocalDate | null;
  /** Days past the expected return, computed when read; `null` when not late. */
  readonly overdueDays: number | null;
  readonly state: CustodyState;
  readonly deliveredAt: string;
  readonly term: { readonly state: 'none' | 'pending' | 'settled'; readonly documentId: Id | null; readonly requestId: Id | null; readonly signedDocumentId: Id | null };
  readonly returnDue: { readonly id: Id; readonly dueOn: LocalDate; readonly state: ReturnDueState; readonly trackingReference: string | null; readonly version: number } | null;
}

export interface CustodyFacts {
  readonly id: Id;
  readonly deliveryId: Id;
  readonly holderKind: HolderKind;
  readonly relationshipId: Id | null;
  readonly workLocationId: Id | null;
  readonly assetId: Id | null;
  readonly assetTypeId: Id;
  readonly quantity: number;
  readonly conditionOut: Condition;
  readonly accessories: string | null;
  readonly expectedReturn: LocalDate | null;
  readonly state: CustodyState;
}

/** Builds Custody views from rows the access module returned whole. */
export async function custodyViews(ctx: OperationContext, rows: readonly CustodyFacts[]): Promise<CustodyView[]> {
  if (rows.length === 0) return [];
  const today = assetsToday(ctx);
  const labels = await itemLabels(ctx, { assetTypeIds: rows.map(row => row.assetTypeId), assetIds: rows.flatMap(row => (row.assetId ? [row.assetId] : [])) });
  const deliveries = await deliveriesOf(ctx, rows.map(row => row.deliveryId));
  const dues = await ctx.tx.select().from(assetsReturnDue)
    .where(and(eq(assetsReturnDue.organizationId, ctx.organization.id), inArray(assetsReturnDue.custodyId, rows.map(row => row.id)), inArray(assetsReturnDue.state, ['open', 'dispatched'])));
  const terms = new Map<Id, 'pending' | 'settled'>();
  for (const delivery of deliveries.values()) terms.set(delivery.id, await termSettled(ctx, delivery));
  return rows.map((row) => {
    const delivery = deliveries.get(row.deliveryId);
    const asset = row.assetId ? labels.assets.get(row.assetId) : undefined;
    const due = dues.find(item => item.custodyId === row.id);
    return {
      ...row,
      assetTypeName: labels.types.get(row.assetTypeId)?.name ?? '',
      tag: asset?.tag ?? null,
      serialNumber: asset?.serialNumber ?? null,
      model: asset?.model ?? null,
      overdueDays: row.state === 'open' ? overdueDays(row.expectedReturn, today) : null,
      deliveredAt: delivery?.deliveredAt ?? '',
      term: {
        state: delivery?.termRequestId ? terms.get(delivery.id) ?? 'pending' : 'none',
        documentId: delivery?.termDocumentId ?? null,
        requestId: delivery?.termRequestId ?? null,
        signedDocumentId: delivery?.signedTermDocumentId ?? null,
      },
      returnDue: due ? { id: due.id, dueOn: due.dueOn, state: due.state, trackingReference: due.trackingReference, version: due.version } : null,
    };
  });
}

/**
 * Reading Custodies through the access module: one helper every read of the group uses, and the
 * read of what one relationship holds (the Person Record tab "Equipment and access").
 */
import { type SQL, and, desc, eq } from 'drizzle-orm';
import type { PermissionCode } from '@imans/app-kit';
import { defineQuery, type OperationContext } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import { field, readAboutHolders } from './access';
import { noPermission } from './errors';
import { ASSETS_VIEW, custodyKind } from './kinds';
import { assetsCustody } from './schema';
import { type CustodyFacts, type CustodyView, custodyViews } from './views';

/** The Custodies matching `where` that the viewer may read whole, as facts. */
export async function readCustodies(ctx: OperationContext, input: { capability: PermissionCode; where: readonly SQL[]; selfOnly?: boolean; limit?: number }): Promise<CustodyFacts[]> {
  const rows = await readAboutHolders<CustodyFacts & { createdAt: string }>(ctx, {
    capability: input.capability,
    subjectKind: custodyKind,
    anchors: assetsCustody,
    tables: assetsCustody,
    ...(input.selfOnly ? { selfOnly: true } : {}),
    query: ({ where, select }) => ctx.tx.select({
      id: assetsCustody.id,
      deliveryId: assetsCustody.deliveryId,
      holderKind: assetsCustody.holderKind,
      relationshipId: assetsCustody.relationshipId,
      workLocationId: assetsCustody.workLocationId,
      assetId: assetsCustody.assetId,
      assetTypeId: assetsCustody.assetTypeId,
      quantity: assetsCustody.quantity,
      conditionOut: assetsCustody.conditionOut,
      accessories: assetsCustody.accessories,
      expectedReturn: assetsCustody.expectedReturn,
      state: assetsCustody.state,
      createdAt: assetsCustody.createdAt,
      ...select,
    }).from(assetsCustody)
      .where(and(eq(assetsCustody.organizationId, ctx.organization.id), ...input.where, where))
      .orderBy(desc(assetsCustody.createdAt))
      .limit(input.limit ?? 500),
  });
  const out: CustodyFacts[] = [];
  for (const row of rows) {
    if (row.accessHidden.length > 0) continue;
    const deliveryId = field(row, 'deliveryId');
    const holderKind = field(row, 'holderKind');
    const assetTypeId = field(row, 'assetTypeId');
    const conditionOut = field(row, 'conditionOut');
    const state = field(row, 'state');
    const quantity = field(row, 'quantity');
    if (deliveryId === null || holderKind === null || assetTypeId === null || conditionOut === null || state === null || quantity === null) continue;
    out.push({
      id: row.id,
      deliveryId,
      holderKind,
      relationshipId: field(row, 'relationshipId'),
      workLocationId: field(row, 'workLocationId'),
      assetId: field(row, 'assetId'),
      assetTypeId,
      quantity,
      conditionOut,
      accessories: field(row, 'accessories'),
      expectedReturn: field(row, 'expectedReturn'),
      state,
    });
  }
  return out;
}

/** What one relationship (or every relationship of a Person) holds and held, newest first (the Person Record tab "Equipment and access"). */
export const custodiesOf = defineQuery('assets.custodiesOf', async (ctx, input: { relationshipId?: Id; personId?: Id; includeClosed?: boolean }): Promise<CustodyView[]> => {
  if (!ctx.can(ASSETS_VIEW)) throw noPermission(ASSETS_VIEW);
  const holder = input.relationshipId ? eq(assetsCustody.relationshipId, input.relationshipId) : input.personId ? eq(assetsCustody.personId, input.personId) : null;
  if (holder === null) return [];
  const rows = await readCustodies(ctx, {
    capability: ASSETS_VIEW,
    where: [holder, ...(input.includeClosed ? [] : [eq(assetsCustody.state, 'open')])],
  });
  return custodyViews(ctx, rows);
});

/**
 * For me › My equipment ("Pages and navigation" `/huvela/me/equipment`): what I hold under each of
 * my relationships, the term of each Delivery (to accept, or accepted), the receipts of what I
 * returned, returns due with where, by when and the shipping instructions, my requests and the
 * occurrences I reported or that are about my items. Read under the self rule only (`selfOnly`): no
 * Grant opens another Person's page here. A user linked to no Person has nothing.
 */
import { and, desc, eq, inArray } from 'drizzle-orm';
import { linkedPersonOf } from '../../../kernel/access';
import { defineQuery } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import { people } from '../../../kernel/people-port';
import type { LocalDate } from '../../../kernel/time';
import type { Condition, OccurrenceKind, OccurrenceOutcome, RequestState, ReturnReason } from './domain/model';
import { noPermission } from './errors';
import { readCustodies } from './custodies';
import { ASSETS_REQUEST, SELF_USE, assetsToday } from './kinds';
import { assetTypes } from './inventory';
import { assetsCustody, assetsOccurrence, assetsRequest, assetsReturn } from './schema';
import { settingsOf } from './settings';
import { type CustodyView, custodyViews, itemLabels } from './views';

export interface MyRelationship {
  readonly relationshipId: Id;
  readonly legalEntityId: Id;
}

export interface MyReturn {
  readonly id: Id;
  readonly assetTypeName: string;
  readonly tag: string | null;
  readonly receivedAt: string;
  readonly condition: Condition | null;
  readonly reason: ReturnReason;
  readonly receiptDocumentId: Id | null;
}

export interface MyRequest {
  readonly id: Id;
  readonly assetTypeName: string;
  readonly quantity: number;
  readonly state: RequestState;
  readonly requestedAt: string;
  readonly version: number;
}

export interface MyOccurrence {
  readonly id: Id;
  readonly kind: OccurrenceKind;
  readonly assetTypeName: string;
  readonly occurredOn: LocalDate;
  readonly outcome: OccurrenceOutcome | null;
}

export interface MyEquipment {
  /** `false` when the user is linked to no Person: the page says so. */
  readonly linked: boolean;
  readonly relationships: readonly MyRelationship[];
  readonly holding: readonly CustodyView[];
  readonly returned: readonly MyReturn[];
  readonly requests: readonly MyRequest[];
  readonly occurrences: readonly MyOccurrence[];
  readonly shippingInstructions: string | null;
  /** What may be asked for: active Asset Types. */
  readonly requestable: readonly { readonly id: Id; readonly name: string; readonly requiresApproval: boolean }[];
  readonly mayRequest: boolean;
}

const EMPTY: MyEquipment = { linked: false, relationships: [], holding: [], returned: [], requests: [], occurrences: [], shippingInstructions: null, requestable: [], mayRequest: false };

export const myEquipment = defineQuery('assets.myEquipment', async (ctx, _input: Record<string, never>): Promise<MyEquipment> => {
  if (!ctx.can(SELF_USE)) throw noPermission(SELF_USE);
  const personId = await linkedPersonOf(ctx);
  if (personId === null) return EMPTY;
  const today = assetsToday(ctx);
  const relationships = (await people(ctx).relationshipsOf(ctx, { personId, on: today }))
    .map(item => ({ relationshipId: item.relationshipId, legalEntityId: item.legalEntityId }));
  const custodyRows = await readCustodies(ctx, { capability: SELF_USE, where: [eq(assetsCustody.personId, personId)], selfOnly: true });
  const holding = await custodyViews(ctx, custodyRows.filter(row => row.state === 'open'));
  const allIds = custodyRows.map(row => row.id);
  const returns = allIds.length === 0
    ? []
    : await ctx.tx.select().from(assetsReturn)
        .where(and(eq(assetsReturn.organizationId, ctx.organization.id), inArray(assetsReturn.custodyId, allIds)))
        .orderBy(desc(assetsReturn.receivedAt));
  const requests = await ctx.tx.select().from(assetsRequest)
    .where(and(eq(assetsRequest.organizationId, ctx.organization.id), eq(assetsRequest.personId, personId)))
    .orderBy(desc(assetsRequest.createdAt)).limit(50);
  const occurrences = await ctx.tx.select().from(assetsOccurrence)
    .where(and(eq(assetsOccurrence.organizationId, ctx.organization.id), eq(assetsOccurrence.personId, personId)))
    .orderBy(desc(assetsOccurrence.occurredOn)).limit(50);
  const byCustody = new Map(custodyRows.map(row => [row.id, row]));
  const labels = await itemLabels(ctx, {
    assetTypeIds: [...custodyRows.map(row => row.assetTypeId), ...requests.map(row => row.assetTypeId)],
    assetIds: custodyRows.flatMap(row => (row.assetId ? [row.assetId] : [])),
  });
  const typeName = (id: Id | undefined) => (id ? labels.types.get(id)?.name ?? '' : '');
  const settings = await settingsOf(ctx);
  const types = await assetTypes(ctx, {});
  return {
    linked: true,
    relationships,
    holding,
    returned: returns.map((row) => {
      const custody = byCustody.get(row.custodyId);
      return {
        id: row.id,
        assetTypeName: typeName(custody?.assetTypeId),
        tag: custody?.assetId ? labels.assets.get(custody.assetId)?.tag ?? null : null,
        receivedAt: row.receivedAt,
        condition: row.condition,
        reason: row.reason,
        receiptDocumentId: row.receiptDocumentId,
      };
    }),
    requests: requests.map(row => ({ id: row.id, assetTypeName: typeName(row.assetTypeId), quantity: row.quantity, state: row.state, requestedAt: row.createdAt, version: row.version })),
    occurrences: occurrences.map(row => ({ id: row.id, kind: row.kind, assetTypeName: typeName(byCustody.get(row.custodyId)?.assetTypeId), occurredOn: row.occurredOn, outcome: row.outcome })),
    shippingInstructions: settings.shippingInstructions,
    requestable: types.map(type => ({ id: type.id, name: type.name, requiresApproval: type.requiresApproval })),
    // A former worker still sees what is due and their receipts (ADR 0081), but asks for nothing.
    mayRequest: ctx.can(ASSETS_REQUEST) && relationships.length > 0,
  };
});

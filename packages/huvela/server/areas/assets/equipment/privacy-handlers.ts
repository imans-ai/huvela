/**
 * What the equipment group holds about a Person, for an access request (export), and how it is
 * disposed of (erase, called only by the privacy module's disposal path, inside it, for one Legal
 * Entity's record). Third parties (who received, inspected or referred) are left out of the export.
 * Assets themselves are the Organization's property and stay; only the Person's rows go.
 */
import { and, eq, inArray } from 'drizzle-orm';
import type { ErasureScope } from '../../../db/schema/columns';
import type { OperationContext } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import {
  assetsChargeReferral, assetsCustody, assetsDelivery, assetsEquipmentAction, assetsOccurrence, assetsProvision, assetsRequest, assetsReturn, assetsReturnDue,
} from './schema';

const without = (row: object, keys: readonly string[]) => Object.fromEntries(Object.entries(row).filter(([key]) => !keys.includes(key)));
const THIRD_PARTIES = ['organizationId', 'deliveredBy', 'receivedBy', 'inspectorPersonId', 'reportedBy', 'resolvedBy', 'referredBy', 'claimedBy', 'actedBy', 'requestedBy'];

export async function exportEquipment(ctx: OperationContext, personId: Id) {
  const of = ctx.organization.id;
  const strip = (rows: readonly object[]) => rows.map(row => without(row, THIRD_PARTIES));
  const custodies = await ctx.tx.select().from(assetsCustody).where(and(eq(assetsCustody.organizationId, of), eq(assetsCustody.personId, personId)));
  const occurrences = await ctx.tx.select().from(assetsOccurrence).where(and(eq(assetsOccurrence.organizationId, of), eq(assetsOccurrence.personId, personId)));
  // Returns and Charge Referrals carry no Person: they are the Person's through their Custody or Occurrence.
  const custodyIds = custodies.map(row => row.id);
  const occurrenceIds = occurrences.map(row => row.id);
  return {
    journeyActions: strip(await ctx.tx.select().from(assetsEquipmentAction).where(and(eq(assetsEquipmentAction.organizationId, of), eq(assetsEquipmentAction.personId, personId)))),
    custodies: strip(custodies),
    deliveries: strip(await ctx.tx.select().from(assetsDelivery).where(and(eq(assetsDelivery.organizationId, of), eq(assetsDelivery.personId, personId)))),
    returns: custodyIds.length === 0 ? [] : strip(await ctx.tx.select().from(assetsReturn).where(and(eq(assetsReturn.organizationId, of), inArray(assetsReturn.custodyId, custodyIds)))),
    returnsDue: strip(await ctx.tx.select().from(assetsReturnDue).where(and(eq(assetsReturnDue.organizationId, of), eq(assetsReturnDue.personId, personId)))),
    provisions: strip(await ctx.tx.select().from(assetsProvision).where(and(eq(assetsProvision.organizationId, of), eq(assetsProvision.personId, personId)))),
    requests: strip(await ctx.tx.select().from(assetsRequest).where(and(eq(assetsRequest.organizationId, of), eq(assetsRequest.personId, personId)))),
    occurrences: strip(occurrences),
    chargeReferrals: occurrenceIds.length === 0
      ? []
      : strip(await ctx.tx.select().from(assetsChargeReferral).where(and(eq(assetsChargeReferral.organizationId, of), inArray(assetsChargeReferral.occurrenceId, occurrenceIds)))),
  };
}

/** Deletes the Person's equipment rows under one Legal Entity, children first. */
export async function eraseEquipment(ctx: OperationContext, personId: Id, scope: ErasureScope): Promise<void> {
  const of = ctx.organization.id;
  await ctx.tx.delete(assetsEquipmentAction).where(and(eq(assetsEquipmentAction.organizationId, of), eq(assetsEquipmentAction.personId, personId), eq(assetsEquipmentAction.legalEntityId, scope.legalEntityId)));
  const custodies = await ctx.tx.select({ id: assetsCustody.id, deliveryId: assetsCustody.deliveryId }).from(assetsCustody)
    .where(and(eq(assetsCustody.organizationId, of), eq(assetsCustody.personId, personId), eq(assetsCustody.legalEntityId, scope.legalEntityId)));
  const custodyIds = custodies.map(row => row.id);
  const occurrences = custodyIds.length === 0
    ? []
    : await ctx.tx.select({ id: assetsOccurrence.id }).from(assetsOccurrence).where(and(eq(assetsOccurrence.organizationId, of), inArray(assetsOccurrence.custodyId, custodyIds)));
  if (occurrences.length > 0) {
    await ctx.tx.delete(assetsChargeReferral).where(and(eq(assetsChargeReferral.organizationId, of), inArray(assetsChargeReferral.occurrenceId, occurrences.map(row => row.id))));
    await ctx.tx.delete(assetsOccurrence).where(and(eq(assetsOccurrence.organizationId, of), inArray(assetsOccurrence.id, occurrences.map(row => row.id))));
  }
  await ctx.tx.delete(assetsRequest).where(and(eq(assetsRequest.organizationId, of), eq(assetsRequest.personId, personId), eq(assetsRequest.legalEntityId, scope.legalEntityId)));
  if (custodyIds.length > 0) {
    await ctx.tx.delete(assetsReturnDue).where(and(eq(assetsReturnDue.organizationId, of), inArray(assetsReturnDue.custodyId, custodyIds)));
    await ctx.tx.delete(assetsReturn).where(and(eq(assetsReturn.organizationId, of), inArray(assetsReturn.custodyId, custodyIds)));
    await ctx.tx.delete(assetsCustody).where(and(eq(assetsCustody.organizationId, of), inArray(assetsCustody.id, custodyIds)));
  }
  await ctx.tx.delete(assetsProvision).where(and(eq(assetsProvision.organizationId, of), eq(assetsProvision.personId, personId), eq(assetsProvision.legalEntityId, scope.legalEntityId)));
  const deliveryIds = [...new Set(custodies.map(row => row.deliveryId))];
  if (deliveryIds.length > 0) await ctx.tx.delete(assetsDelivery).where(and(eq(assetsDelivery.organizationId, of), inArray(assetsDelivery.id, deliveryIds)));
}

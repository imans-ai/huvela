/**
 * What the equipment group registers at boot, called from its composition file: the subject kinds
 * of its records, the Asset Type Catalog, the Request Type `assets.item_request`, its notification
 * types, its due work, the Assets import sheet, how the derived rules reach its capabilities, and
 * how its Person ids move when two Persons are merged.
 */
import { and, eq } from 'drizzle-orm';
import { registerCapability } from '../../../kernel/access';
import { registerRequestType } from '../../../kernel/approvals';
import { registerCatalogKind } from '../../../kernel/catalog';
import type { CommandContext } from '../../../kernel/http';
import { type Id, subjectKinds } from '../../../kernel/ids';
import { registerSheet } from '../../../kernel/import';
import { registerNotificationType } from '../../../kernel/notifications';
import { type MergeRepoint, registerMergeRepoint } from '../../../kernel/people-port';
import { registerWorkHandler } from '../../../kernel/scheduler';
import {
  ASSETS_CHARGE_REFER, ASSETS_CONFIGURE, ASSETS_MANAGE, ASSETS_REQUEST, ASSETS_VIEW, assetKind, assetTypeCatalog, assetTypeKind, assetsSettingsKind,
  chargeReferralKind, custodyKind, deliveryKind, kitKind, occurrenceKind, provisionKind, requestKind, returnDueKind, returnKind,
} from './kinds';
import { NOTIFICATION_TYPES } from './notices';
import { onReturnGrace } from './occurrences';
import { onReservationExpiry } from './provisions';
import { itemRequestType } from './requests';
import { assetsCustody, assetsDelivery, assetsEquipmentAction, assetsOccurrence, assetsProvision, assetsRequest, assetsReturn, assetsReturnDue, assetsType } from './schema';
import { assetSheet } from './sheet';
import { reservationExpiryWork, returnGraceWork } from './work-kinds';

/**
 * Moves the absorbed Person's rows to the survivor. Returns and Charge Referrals are immutable and
 * carry no Person (only the relationship, which a merge keeps), so nothing immutable changes; the
 * inspector named on a Return stays as recorded.
 */
async function repoint(ctx: CommandContext, input: { readonly from: Id; readonly to: Id }): Promise<void> {
  const of = ctx.organization.id;
  await ctx.tx.update(assetsEquipmentAction).set({ personId: input.to }).where(and(eq(assetsEquipmentAction.organizationId, of), eq(assetsEquipmentAction.personId, input.from)));
  await ctx.tx.update(assetsProvision).set({ personId: input.to }).where(and(eq(assetsProvision.organizationId, of), eq(assetsProvision.personId, input.from)));
  await ctx.tx.update(assetsDelivery).set({ personId: input.to }).where(and(eq(assetsDelivery.organizationId, of), eq(assetsDelivery.personId, input.from)));
  await ctx.tx.update(assetsCustody).set({ personId: input.to }).where(and(eq(assetsCustody.organizationId, of), eq(assetsCustody.personId, input.from)));
  await ctx.tx.update(assetsReturnDue).set({ personId: input.to }).where(and(eq(assetsReturnDue.organizationId, of), eq(assetsReturnDue.personId, input.from)));
  await ctx.tx.update(assetsRequest).set({ personId: input.to }).where(and(eq(assetsRequest.organizationId, of), eq(assetsRequest.personId, input.from)));
  await ctx.tx.update(assetsRequest).set({ requesterPersonId: input.to }).where(and(eq(assetsRequest.organizationId, of), eq(assetsRequest.requesterPersonId, input.from)));
  await ctx.tx.update(assetsOccurrence).set({ personId: input.to }).where(and(eq(assetsOccurrence.organizationId, of), eq(assetsOccurrence.personId, input.from)));
  await ctx.tx.update(assetsType).set({ custodianPersonId: input.to }).where(and(eq(assetsType.organizationId, of), eq(assetsType.custodianPersonId, input.from)));
}

const mergeRepoint: MergeRepoint = {
  module: 'assets',
  moves: [
    assetsEquipmentAction.personId, assetsProvision.personId, assetsDelivery.personId, assetsCustody.personId, assetsReturnDue.personId, assetsRequest.personId, assetsRequest.requesterPersonId,
    assetsOccurrence.personId, assetsType.custodianPersonId,
  ],
  keeps: [assetsReturn.inspectorPersonId],
  repoint,
};

export function registerEquipment(): void {
  for (const kind of [assetKind, assetTypeKind, kitKind, provisionKind, deliveryKind, custodyKind, returnKind, returnDueKind, requestKind, occurrenceKind, chargeReferralKind, assetsSettingsKind]) {
    subjectKinds.register(kind, 'assets');
  }
  registerCatalogKind(assetTypeCatalog);
  registerRequestType(itemRequestType);
  for (const type of NOTIFICATION_TYPES) registerNotificationType(type);
  registerWorkHandler(reservationExpiryWork, async (ctx, work) => onReservationExpiry(ctx, work.payload.provisionId));
  registerWorkHandler(returnGraceWork, async (ctx, work) => onReturnGrace(ctx, work.payload.returnDueId));
  registerSheet(assetSheet);
  // The holder or their manager asks for an item and reports an occurrence; a former worker still
  // records the dispatch of a return (ADR 0081). Seeing and changing Custody needs a Grant.
  registerCapability(ASSETS_REQUEST, { owner: 'assets', self: 'write', manager: 'write', stages: ['worker', 'former'] });
  registerCapability(ASSETS_VIEW, { owner: 'assets', self: 'none', manager: 'none' });
  registerCapability(ASSETS_MANAGE, { owner: 'assets', self: 'none', manager: 'none' });
  registerCapability(ASSETS_CONFIGURE, { owner: 'assets', self: 'none', manager: 'none' });
  registerCapability(ASSETS_CHARGE_REFER, { owner: 'assets', self: 'none', manager: 'none' });
  registerMergeRepoint(mergeRepoint);
}

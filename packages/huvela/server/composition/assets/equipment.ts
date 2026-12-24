/**
 * Composition registration of operation group `equipment` of the `assets` area: its subject kinds,
 * Catalog, Request Type, notification types, due work, import sheet and capability rules; the
 * Person Record tab "Equipment and access" (the rule that lists it, through the people area's
 * frame registry); and the Home card "My queue" for Custodians. Run at boot by
 * `server/composition/assets.ts`, in the group order.
 *
 * Equipment also answers the Journey Actions and Holdings registries.
 */
import { authorizeDeliveryDocument, deliveryKind, equipmentHoldingsSource, equipmentJourneyActions, queueCounts, registerEquipment } from '../../areas/assets';
import { registerHoldingsSource, registerJourneyAction } from '../../areas/journeys/ports';
import { registerRecordTabRule } from '../../areas/people/ports';
import { registerSubjectAuthorizer } from '../../kernel/documents';
import { defineHomeCard, registerHomeCard } from '../../kernel/nav';
import { register as registerIssuance } from './issuance';

/** The Person Record tab's id, the same as the client contribution's. */
const EQUIPMENT_TAB = 'equipment.equipment-and-access';

export function register(): void {
  registerEquipment();
  registerIssuance();
  for (const action of equipmentJourneyActions) registerJourneyAction(action);
  registerHoldingsSource(equipmentHoldingsSource);
  registerSubjectAuthorizer(deliveryKind, authorizeDeliveryDocument, { perDocument: true });
  registerRecordTabRule({
    id: EQUIPMENT_TAB,
    visible: (_ctx, viewer) => !viewer.self && viewer.can('huvela.assets.view'),
  });
  registerHomeCard(defineHomeCard({
    id: 'assets.queue',
    order: 60,
    permission: 'huvela.assets.view',
    data: async ctx => ({ ...await queueCounts(ctx, {}) }),
  }));
}

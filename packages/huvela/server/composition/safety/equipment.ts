/**
 * Composition registration of operation group `equipment` of the `safety` area: wires its
 * registries, port implementations, handlers, subscribers and due work. Run at boot by
 * `server/composition/safety.ts`, in the group order.
 */
import { collectEquipmentAction, equipmentHoldingsSource } from '../../areas/safety';
import { registerHoldingsSource, registerJourneyAction } from '../../areas/journeys/ports';
import { registerCapability } from '../../kernel/access';
import { registerCatalogKind } from '../../kernel/catalog';
import { ppeEquipmentType } from '../../areas/safety/ports';

export function register(): void {
  registerCapability('huvela.safety.equipment_issue', { owner: 'safety', self: 'none', manager: 'none' });
  registerCatalogKind(ppeEquipmentType);
  registerHoldingsSource(equipmentHoldingsSource);
  registerJourneyAction(collectEquipmentAction);
}

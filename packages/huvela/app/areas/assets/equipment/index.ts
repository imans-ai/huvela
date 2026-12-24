/**
 * Operation group `equipment` of the `assets` area, client side: the reads and commands of the
 * equipment routes, the action form, the inventory forms, the Kit editor, the Person Record tab
 * "Equipment and access" (registered in the people frame) and the Home card "My queue". Never
 * imports `server/`.
 */
import { defineHomeCard } from '../../../kernel/screens';
import { registerRecordTab } from '../../people';
import EquipmentAccessTab from './EquipmentAccessTab.vue';
import QueueCard from './QueueCard.vue';

/** The tab's id, the same as the server's rule (`server/composition/assets/equipment.ts`). */
export const EQUIPMENT_TAB = 'equipment.equipment-and-access';

registerRecordTab({ id: EQUIPMENT_TAB, labelKey: 'huvela.assets.equipment.tab.label', order: 80, component: EquipmentAccessTab });

export const homeCards = [defineHomeCard({ id: 'assets.queue', component: QueueCard })];

export {
  newIdempotencyKey, useAsset, useAssetQueue, useAssetTypes, useCustodiesOf, useEquipmentCommands, useEquipmentSettings, useInventory, useKits,
  useMyEquipment,
} from './queries';
export { ASSET_STATES, CONDITIONS, OCCURRENCE_KINDS, OCCURRENCE_OUTCOMES, TRACKINGS } from './types';
export type {
  AssetDetail, AssetRow, AssetState, AssetTypeRow, Condition, CustodianQueue, CustodyRow, EquipmentAction, EquipmentActionTarget, EquipmentSettings,
  HolderCard, KitRow, MyEquipment, OccurrenceKind, OccurrenceLine, ProvisionLine, RequestLine, ReturnLine, TermLine,
} from './types';
export { default as AssetForm } from './AssetForm.vue';
export { default as AssetTypeForm } from './AssetTypeForm.vue';
export { default as EquipmentActionForm } from './EquipmentActionForm.vue';
export { default as HolderLine } from './HolderLine.vue';
export { default as KitEditor } from './KitEditor.vue';
export { EquipmentAccessTab };

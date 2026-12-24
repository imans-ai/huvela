/**
 * Operation group `equipment` of the `assets` area, server side (ADR 0083, ADR 0084): equipment and
 * items under a relationship's responsibility. Re-exported by the area's entry point.
 *
 * - Inventory: `saveAssetType`, `assetTypes`; `saveAsset`, `retireAsset`, `inventory`, `asset` (with
 *   its Custody history); the Assets import sheet.
 * - Kits: `saveKit`, `kits`, `kitFor` (the additive resolution for a relationship on a date),
 *   `reconcileKit` (a move's proposals).
 * - Provisioning: `addProvision`, `reserve`, `waiveProvision`, `claimProvision`.
 * - Custody: `recordDelivery` (one Term of Responsibility per Delivery, with its Acceptance),
 *   `storeSignedTerm`, `recordReturn` (with a receipt), `carryOver`, `requestReturn`,
 *   `recordDispatch`, `claimReturnDue`.
 * - Requests and occurrences: `requestItem`, `withdrawRequest` (Request Type `assets.item_request`),
 *   `reportOccurrence`, `resolveOccurrence`, `referCharge` (never a deduction).
 * - Reads: `queue` (the Custodian queue), `myEquipment`, `custodiesOf`, `equipmentSettings`;
 *   `saveEquipmentSettings`.
 * - For the `journeys` area: `equipmentJourneyActions` (`assets.provide_equipment`,
 *   `assets.reconcile_kit`, `assets.collect_returns`) and `equipmentHoldingsSource`.
 * - Events `assets.delivery.recorded.v1`, `assets.return.recorded.v1`, `assets.occurrence.opened.v1`,
 *   `assets.charge.referred.v1`; due work `assets.reservationExpiry`, `assets.returnGrace`.
 *
 * Hidden: Kit merge and provenance, reservation and its expiry, the holder rule and its anchors,
 * what a Custodian may see (the journey card), terms and receipts as generated Documents, overdue
 * and grace, Asset state transitions.
 */
export { asset, assetTypes, inventory, retireAsset, saveAsset, saveAssetType } from './inventory';
export type { AssetDetail, AssetHolder, AssetTypeView, AssetView, CustodyHistoryEntry, InventoryFilter, SaveAssetInput, SaveAssetTypeInput } from './inventory';
export { kitFor, kits, saveKit } from './kits';
export type { KitView, SaveKitInput } from './kits';
export { addProvision, claimProvision, reserve, waiveProvision } from './provisions';
export { authorizeDeliveryDocument, recordDelivery, storeSignedTerm } from './deliveries';
export { deliveryKind } from './kinds';
export type { DeliveryLineInput, DeliveryResult, RecordDeliveryInput } from './deliveries';
export { carryOver, claimReturnDue, recordDispatch, recordReturn, requestReturn } from './returns';
export type { RecordReturnInput } from './returns';
export { ITEM_REQUEST_TYPE, itemRequestType, requestItem, withdrawRequest } from './requests';
export type { RequestItemInput } from './requests';
export { referCharge, reportOccurrence, resolveOccurrence } from './occurrences';
export type { ReferChargeInput, ReportOccurrenceInput, ResolveOccurrenceInput } from './occurrences';
export { queue, queueCounts } from './queue';
export type { CustodianQueue, OccurrenceLine, ProvisionLine, QueueFilter, RequestLine, ReturnLine, TermLine } from './queue';
export { myEquipment } from './mine';
export type { MyEquipment, MyOccurrence, MyRequest, MyReturn } from './mine';
export { custodiesOf } from './custodies';
export type { CustodyView } from './views';
export { equipmentSettings, saveEquipmentSettings } from './settings';
export type { EquipmentSettingsView, SaveEquipmentSettingsInput } from './settings';
export { equipmentHoldingsSource, equipmentJourneyActions, kitDifferenceFor, reconcileKit } from './journeys';
export type { ReconcileLine } from './journeys';
export type { HolderCard } from './holders';
export { chargeReferred, deliveryRecorded, occurrenceOpened, returnRecorded } from './events';
export { reservationExpiryWork, returnGraceWork } from './work-kinds';
export { assetSheet } from './sheet';
export { registerEquipment } from './registration';
export { registerProtectiveTypeHint } from './classification';
export { deliverAtCounter, disputeEquipmentReceipt, equipmentDueFor, equipmentHeldFor, equipmentIssuanceStatuses } from './issuance';
export { ASSET_STATES, CONDITIONS, OCCURRENCE_KINDS, OCCURRENCE_OUTCOMES, TRACKINGS } from './domain/model';
export type { AssetState, Condition, OccurrenceKind, OccurrenceOutcome, Tracking } from './domain/model';
export type { KitLine, KitPredicates, KitResolution, ResolvedLine } from './domain/kits';
export * as equipmentInputs from './inputs';

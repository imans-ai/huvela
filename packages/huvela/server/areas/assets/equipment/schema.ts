/**
 * Tables of operation group `equipment` of the `assets` area, in the `huvela` schema (ADR 0013),
 * prefixed `assets_`. Re-exported by the area's `schema.ts`.
 *
 * - `assets_type`: an Asset Type over an item of the `assets.asset_type` Catalog, with the rules
 *   that item carries (tracking, returnable, term required, inspection on return, approval of
 *   requests, the named Custodian when not the profile holders).
 * - `assets_asset`: one individually tracked thing: tag unique per Organization, serial number,
 *   model, owner Legal Entity, Establishment or Work Location, state.
 * - `assets_kit`, `assets_kit_line`: additive Kits with closed predicates; a line is an Asset Type
 *   and quantity or a Work Resource (the `work-access` group's) and level.
 * - `assets_provision`: one line to provide to a relationship, from a Kit, a request or by hand:
 *   planned, reserved (an Asset picked until a date), delivered, or waived.
 * - `assets_delivery`, `assets_custody`: one act of delivery and the items it opened, each held by
 *   an Employment Relationship or a Work Location (ADR 0084), with the Term of Responsibility and
 *   its Acceptance request.
 * - `assets_return` (immutable): what came back, in what condition, the receipt.
 * - `assets_return_due`: a return-due line opened for a leaver or a move, with a dispatch a remote
 *   worker records.
 * - `assets_request`: an Asset Request. `assets_occurrence`: an Asset Occurrence.
 * - `assets_charge_referral` (immutable): a Charge Referral (ADR 0083): a reason, the worker's
 *   account and evidence, handed to payroll by event. Nothing here computes an amount.
 * - `assets_settings`: the Organization's grace period and return shipping instructions.
 *
 * Every mutable row about a holder carries the holder's Person, relationship and Legal Entity,
 * written at the command from the people area's facts, so the access module decides reads in plain
 * SQL and a Person merge re-points them. The two immutable tables carry the relationship and the
 * Legal Entity only (a merge never changes an Employment Relationship's id); their Person is the
 * Custody's or the Occurrence's. The
 * Legal Entity, Establishment, Work Location and relationship are other modules' rows: checked
 * through their entry points, without a foreign key.
 */
import { sql } from 'drizzle-orm';
import { boolean, check, index, integer, jsonb, text, unique } from 'drizzle-orm/pg-core';
import { classified, enumColumn, idColumn, instantColumn, localDateColumn, tenantTable } from '../../../db/schema/columns';
import type { Id } from '../../../kernel/ids';
import type { KitPredicates } from './domain/kits';
import {
  ASSET_STATES, CONDITIONS, CUSTODY_STATES, DELIVERY_STATES, HOLDER_KINDS, OCCURRENCE_KINDS, OCCURRENCE_OUTCOMES, PROVISION_ORIGINS, PROVISION_STATES,
  REQUEST_STATES, RETURN_DUE_STATES, RETURN_REASONS, TRACKINGS,
} from './domain/model';

const column = (name: string) => sql.identifier(name);

/** The holder columns every row about a holder carries: the access anchors (ADR 0084). */
function holderColumns() {
  return {
    holderKind: enumColumn('holder_kind', HOLDER_KINDS).notNull(),
    relationshipId: idColumn('relationship_id'),
    personId: idColumn('person_id'),
    legalEntityId: idColumn('legal_entity_id').notNull(),
    workLocationId: idColumn('work_location_id'),
    /** For a Work Location holder: the relationship answerable for the shared item, if any. */
    responsibleRelationshipId: idColumn('responsible_relationship_id'),
  };
}

export const assetsType = tenantTable('assets_type', {
  /** The code of an item of the `assets.asset_type` Catalog. */
  code: text('code').notNull(),
  name: text('name').notNull(),
  tracking: enumColumn('tracking', TRACKINGS).notNull(),
  returnable: boolean('returnable').notNull().default(true),
  termRequired: boolean('term_required').notNull().default(true),
  inspectionOnReturn: boolean('inspection_on_return').notNull().default(true),
  /** A request for this type goes to the line manager first. */
  requiresApproval: boolean('requires_approval').notNull().default(false),
  /** A named Custodian; `null`: the holders of the `asset_custodian` profile in scope, else HR. */
  custodianPersonId: idColumn('custodian_person_id'),
  active: boolean('active').notNull().default(true),
  version: integer('version').notNull().default(1),
}, table => [
  unique('assets_type_code_unique').on(table.organizationId, table.code),
]);

export const assetsAsset = tenantTable('assets_asset', {
  assetTypeId: idColumn('asset_type_id').notNull(),
  tag: text('tag').notNull(),
  serialNumber: text('serial_number'),
  model: text('model'),
  /** The Legal Entity that owns it. */
  legalEntityId: idColumn('legal_entity_id').notNull(),
  establishmentId: idColumn('establishment_id'),
  workLocationId: idColumn('work_location_id'),
  state: enumColumn('state', ASSET_STATES).notNull(),
  /** The Provision line it is reserved for, while `reserved`. */
  reservedForProvisionId: idColumn('reserved_for_provision_id'),
  notes: text('notes'),
  retiredAt: instantColumn('retired_at'),
  version: integer('version').notNull().default(1),
}, (table, { reference }) => [
  reference(table.assetTypeId, assetsType),
  unique('assets_asset_tag_unique').on(table.organizationId, table.tag),
  index('assets_asset_state_idx').on(table.organizationId, table.state),
]);

export const assetsKit = tenantTable('assets_kit', {
  name: text('name').notNull(),
  predicates: jsonb('predicates').$type<KitPredicates>().notNull(),
  active: boolean('active').notNull().default(true),
  version: integer('version').notNull().default(1),
});

export const assetsKitLine = tenantTable('assets_kit_line', {
  kitId: idColumn('kit_id').notNull(),
  assetTypeId: idColumn('asset_type_id'),
  quantity: integer('quantity'),
  /** A Work Resource of the `work-access` group; checked through its entry point. */
  workResourceId: idColumn('work_resource_id'),
  level: text('level'),
}, (table, { reference }) => [
  reference(table.kitId, assetsKit),
  reference(table.assetTypeId, assetsType),
  check(
    'assets_kit_line_kind_check',
    sql`(${column('asset_type_id')} is not null and ${column('quantity')} > 0 and ${column('work_resource_id')} is null) or (${column('work_resource_id')} is not null and ${column('level')} is not null and ${column('asset_type_id')} is null)`,
  ),
]);

export const assetsEquipmentAction = tenantTable('assets_equipment_action', {
  ref: text('ref').notNull(),
  action: text('action').notNull(),
  relationshipId: idColumn('relationship_id').notNull(),
  personId: idColumn('person_id').notNull(),
  legalEntityId: idColumn('legal_entity_id').notNull(),
  referenceDate: localDateColumn('reference_date').notNull(),
  returnDueIds: jsonb('return_due_ids').$type<Id[]>().notNull().default(sql`'[]'::jsonb`),
}, table => [unique('assets_equipment_action_ref_unique').on(table.organizationId, table.ref)]);

export const assetsProvision = tenantTable('assets_provision', {
  relationshipId: idColumn('relationship_id').notNull(),
  personId: idColumn('person_id').notNull(),
  legalEntityId: idColumn('legal_entity_id').notNull(),
  ...classified({
    origin: enumColumn('origin', PROVISION_ORIGINS).notNull(),
    assetTypeId: idColumn('asset_type_id').notNull(),
    quantity: integer('quantity').notNull().default(1),
    /** The Kits the line came from (provenance). */
    kitIds: jsonb('kit_ids').$type<readonly Id[]>().notNull().default([]),
    requestId: idColumn('request_id'),
    /** The Journey Action run that opened it (`journeyId:itemKey`), when one did. */
    journeyRef: text('journey_ref'),
    state: enumColumn('state', PROVISION_STATES).notNull(),
    assetId: idColumn('asset_id'),
    reservedUntil: localDateColumn('reserved_until'),
    deliveryId: idColumn('delivery_id'),
    waivedReason: text('waived_reason'),
  }, 'employment'),
  /** Who claimed the line in the queue, and who acted on it last. */
  claimedBy: text('claimed_by'),
  actedBy: text('acted_by'),
  version: integer('version').notNull().default(1),
}, (table, { reference }) => [
  reference(table.assetTypeId, assetsType),
  reference(table.assetId, assetsAsset),
  index('assets_provision_relationship_idx').on(table.organizationId, table.relationshipId),
  index('assets_provision_state_idx').on(table.organizationId, table.state),
]);

export const assetsDelivery = tenantTable('assets_delivery', {
  ...holderColumns(),
  ...classified({
    deliveredAt: instantColumn('delivered_at').notNull(),
    place: text('place'),
    state: enumColumn('state', DELIVERY_STATES).notNull(),
    /** The Term of Responsibility (a generated Document) and the Acceptance asked for it. */
    termDocumentId: idColumn('term_document_id'),
    termRequestId: idColumn('term_request_id'),
    /** The signed printout stored by the Custodian when the holder has no login. */
    signedTermDocumentId: idColumn('signed_term_document_id'),
  }, 'employment'),
  deliveredBy: text('delivered_by').notNull(),
  version: integer('version').notNull().default(1),
}, table => [
  index('assets_delivery_relationship_idx').on(table.organizationId, table.relationshipId),
]);

export const assetsCustody = tenantTable('assets_custody', {
  deliveryId: idColumn('delivery_id').notNull(),
  ...holderColumns(),
  ...classified({
    assetId: idColumn('asset_id'),
    assetTypeId: idColumn('asset_type_id').notNull(),
    quantity: integer('quantity').notNull().default(1),
    conditionOut: enumColumn('condition_out', CONDITIONS).notNull(),
    accessories: text('accessories'),
    evidenceDocumentIds: jsonb('evidence_document_ids').$type<readonly Id[]>().notNull().default([]),
    expectedReturn: localDateColumn('expected_return'),
    state: enumColumn('state', CUSTODY_STATES).notNull(),
    closedAt: instantColumn('closed_at'),
    /** The Custody this one continues after a carry-over between relationships (ADR 0084). */
    carriedFromCustodyId: idColumn('carried_from_custody_id'),
  }, 'employment'),
  version: integer('version').notNull().default(1),
}, (table, { reference }) => [
  reference(table.deliveryId, assetsDelivery),
  reference(table.assetId, assetsAsset),
  reference(table.assetTypeId, assetsType),
  index('assets_custody_relationship_idx').on(table.organizationId, table.relationshipId, table.state),
  index('assets_custody_asset_idx').on(table.organizationId, table.assetId),
]);

export const assetsReturn = tenantTable('assets_return', {
  custodyId: idColumn('custody_id').notNull(),
  relationshipId: idColumn('relationship_id'),
  legalEntityId: idColumn('legal_entity_id').notNull(),
  ...classified({
    receivedAt: instantColumn('received_at').notNull(),
    /** `null` when nothing came back (written off or replaced after a loss). */
    condition: enumColumn('condition', CONDITIONS),
    quantity: integer('quantity').notNull(),
    notes: text('notes'),
    evidenceDocumentIds: jsonb('evidence_document_ids').$type<readonly Id[]>().notNull().default([]),
    receiptDocumentId: idColumn('receipt_document_id'),
    reason: enumColumn('reason', RETURN_REASONS).notNull(),
  }, 'employment'),
  receivedBy: text('received_by').notNull(),
  /** Who inspected it, when not the receiver (a Person of the Organization). */
  inspectorPersonId: idColumn('inspector_person_id'),
}, (table, { reference }) => [
  reference(table.custodyId, assetsCustody),
  index('assets_return_custody_idx').on(table.organizationId, table.custodyId),
]);

export const assetsReturnDue = tenantTable('assets_return_due', {
  custodyId: idColumn('custody_id').notNull(),
  relationshipId: idColumn('relationship_id').notNull(),
  personId: idColumn('person_id').notNull(),
  legalEntityId: idColumn('legal_entity_id').notNull(),
  ...classified({
    dueOn: localDateColumn('due_on').notNull(),
    state: enumColumn('state', RETURN_DUE_STATES).notNull(),
    dispatchedAt: instantColumn('dispatched_at'),
    trackingReference: text('tracking_reference'),
    journeyRef: text('journey_ref'),
    returnId: idColumn('return_id'),
  }, 'employment'),
  claimedBy: text('claimed_by'),
  version: integer('version').notNull().default(1),
}, (table, { reference }) => [
  reference(table.custodyId, assetsCustody),
  index('assets_return_due_relationship_idx').on(table.organizationId, table.relationshipId, table.state),
]);

export const assetsRequest = tenantTable('assets_request', {
  relationshipId: idColumn('relationship_id').notNull(),
  personId: idColumn('person_id').notNull(),
  legalEntityId: idColumn('legal_entity_id').notNull(),
  ...classified({
    assetTypeId: idColumn('asset_type_id').notNull(),
    quantity: integer('quantity').notNull().default(1),
    justification: text('justification').notNull(),
    replacesCustodyId: idColumn('replaces_custody_id'),
    state: enumColumn('state', REQUEST_STATES).notNull(),
    approvalCaseId: idColumn('approval_case_id'),
    provisionId: idColumn('provision_id'),
  }, 'employment'),
  /** The Person who asked (the holder or their manager) and the Host User. */
  requesterPersonId: idColumn('requester_person_id'),
  requestedBy: text('requested_by').notNull(),
  version: integer('version').notNull().default(1),
}, (table, { reference }) => [
  reference(table.assetTypeId, assetsType),
  reference(table.replacesCustodyId, assetsCustody),
  index('assets_request_relationship_idx').on(table.organizationId, table.relationshipId),
]);

export const assetsOccurrence = tenantTable('assets_occurrence', {
  custodyId: idColumn('custody_id').notNull(),
  assetId: idColumn('asset_id'),
  relationshipId: idColumn('relationship_id'),
  personId: idColumn('person_id'),
  legalEntityId: idColumn('legal_entity_id').notNull(),
  ...classified({
    kind: enumColumn('kind', OCCURRENCE_KINDS).notNull(),
    occurredOn: localDateColumn('occurred_on').notNull(),
    reportedAt: instantColumn('reported_at').notNull(),
    description: text('description').notNull(),
    /** Photographs, a police report: Documents readable by the Custodian and HR only. */
    evidenceDocumentIds: jsonb('evidence_document_ids').$type<readonly Id[]>().notNull().default([]),
    outcome: enumColumn('outcome', OCCURRENCE_OUTCOMES),
    resolvedAt: instantColumn('resolved_at'),
    resolutionNote: text('resolution_note'),
  }, 'employment'),
  reportedBy: text('reported_by').notNull(),
  resolvedBy: text('resolved_by'),
  version: integer('version').notNull().default(1),
}, (table, { reference }) => [
  reference(table.custodyId, assetsCustody),
  reference(table.assetId, assetsAsset),
  index('assets_occurrence_relationship_idx').on(table.organizationId, table.relationshipId),
  check('assets_occurrence_resolved_check', sql`(${column('outcome')} is null) = (${column('resolved_at')} is null)`),
]);

export const assetsChargeReferral = tenantTable('assets_charge_referral', {
  occurrenceId: idColumn('occurrence_id').notNull(),
  relationshipId: idColumn('relationship_id').notNull(),
  legalEntityId: idColumn('legal_entity_id').notNull(),
  ...classified({
    reason: text('reason').notNull(),
    /** The worker's own account of what happened (ADR 0083). */
    workerAccount: text('worker_account'),
    evidenceDocumentIds: jsonb('evidence_document_ids').$type<readonly Id[]>().notNull().default([]),
    referredAt: instantColumn('referred_at').notNull(),
  }, 'employment'),
  referredBy: text('referred_by').notNull(),
}, (table, { reference }) => [
  reference(table.occurrenceId, assetsOccurrence),
  unique('assets_charge_referral_occurrence_unique').on(table.organizationId, table.occurrenceId),
]);

export const assetsSettings = tenantTable('assets_settings', {
  graceDays: integer('grace_days').notNull(),
  shippingInstructions: text('shipping_instructions'),
  version: integer('version').notNull().default(1),
}, table => [
  unique('assets_settings_organization_unique').on(table.organizationId),
]);

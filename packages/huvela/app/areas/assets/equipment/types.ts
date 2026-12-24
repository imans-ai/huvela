/**
 * The shapes the equipment routes answer, mirrored for the client (client code never imports
 * server types, ADR 0010). Keep in step with `server/areas/assets/equipment`.
 */
export const TRACKINGS = ['individual', 'quantity'] as const;
export type Tracking = (typeof TRACKINGS)[number];
export const ASSET_STATES = ['available', 'reserved', 'in_custody', 'in_repair', 'missing', 'retired'] as const;
export type AssetState = (typeof ASSET_STATES)[number];
export const CONDITIONS = ['good', 'worn', 'damaged', 'not_working', 'incomplete'] as const;
export type Condition = (typeof CONDITIONS)[number];
export const OCCURRENCE_KINDS = ['loss', 'theft', 'damage', 'malfunction', 'not_returned', 'not_received'] as const;
export type OccurrenceKind = (typeof OCCURRENCE_KINDS)[number];
export const OCCURRENCE_OUTCOMES = ['repair', 'replace', 'write_off', 'recovered', 'no_action'] as const;
export type OccurrenceOutcome = (typeof OCCURRENCE_OUTCOMES)[number];
export type ProvisionState = 'planned' | 'reserved' | 'delivered' | 'waived';
export type ReturnDueState = 'open' | 'dispatched' | 'received' | 'cancelled';
export type RequestState = 'pending' | 'approved' | 'rejected' | 'withdrawn';
export type ReturnReason = 'returned' | 'transferred' | 'replaced' | 'written_off' | 'recatalogued';

export interface HolderCard {
  readonly relationshipId: string;
  readonly personId: string;
  readonly name: string | null;
  readonly jobTitle: string | null;
  readonly unitName: string | null;
  readonly startDate: string | null;
}

export interface AssetTypeRow {
  readonly id: string;
  readonly code: string;
  readonly name: string;
  readonly tracking: Tracking;
  readonly returnable: boolean;
  readonly termRequired: boolean;
  readonly inspectionOnReturn: boolean;
  readonly requiresApproval: boolean;
  readonly custodianPersonId: string | null;
  readonly active: boolean;
  readonly version: number;
}

export type AssetHolder
  = | { readonly kind: 'relationship'; readonly card: HolderCard | null; readonly custodyId: string; readonly expectedReturn: string | null }
    | { readonly kind: 'work_location'; readonly workLocationId: string; readonly custodyId: string }
    | { readonly kind: 'hidden' };

export interface AssetRow {
  readonly id: string;
  readonly assetTypeId: string;
  readonly assetTypeName: string;
  readonly tag: string;
  readonly serialNumber: string | null;
  readonly model: string | null;
  readonly legalEntityId: string;
  readonly establishmentId: string | null;
  readonly workLocationId: string | null;
  readonly state: AssetState;
  readonly notes: string | null;
  readonly holder: AssetHolder | null;
  readonly version: number;
}

export interface CustodyHistoryEntry {
  readonly custodyId: string;
  readonly holderKind: 'relationship' | 'work_location' | null;
  readonly holder: HolderCard | null;
  readonly workLocationId: string | null;
  readonly deliveredAt: string | null;
  readonly conditionOut: Condition | null;
  readonly state: 'open' | 'closed' | null;
  readonly returnedAt: string | null;
  readonly conditionIn: Condition | null;
  readonly reason: ReturnReason | null;
  readonly hidden: boolean;
}

export interface AssetDetail extends AssetRow {
  readonly history: readonly CustodyHistoryEntry[];
}

export type KitLine
  = | { readonly id?: string; readonly kind: 'asset_type'; readonly assetTypeId: string; readonly quantity: number }
    | { readonly id?: string; readonly kind: 'work_resource'; readonly workResourceId: string; readonly level: string };

export interface KitPredicates {
  readonly legalEntityIds: readonly string[];
  readonly establishmentIds: readonly string[];
  readonly workLocationIds: readonly string[];
  readonly unitIds: readonly string[];
  readonly jobIds: readonly string[];
  readonly arrangements: readonly string[];
  readonly relationshipKinds: readonly string[];
  readonly workerCategories: readonly string[];
}

export interface KitRow {
  readonly id: string;
  readonly name: string;
  readonly predicates: KitPredicates;
  readonly lines: readonly KitLine[];
  readonly active: boolean;
  readonly version: number;
}

export interface CustodyRow {
  readonly id: string;
  readonly deliveryId: string;
  readonly holderKind: 'relationship' | 'work_location';
  readonly relationshipId: string | null;
  readonly workLocationId: string | null;
  readonly assetId: string | null;
  readonly assetTypeId: string;
  readonly assetTypeName: string;
  readonly tag: string | null;
  readonly serialNumber: string | null;
  readonly model: string | null;
  readonly quantity: number;
  readonly conditionOut: Condition;
  readonly accessories: string | null;
  readonly expectedReturn: string | null;
  readonly overdueDays: number | null;
  readonly state: 'open' | 'closed';
  readonly deliveredAt: string;
  readonly term: { readonly state: 'none' | 'pending' | 'settled'; readonly documentId: string | null; readonly requestId: string | null; readonly signedDocumentId: string | null };
  readonly returnDue: { readonly id: string; readonly dueOn: string; readonly state: ReturnDueState; readonly trackingReference: string | null; readonly version: number } | null;
}

export interface ProvisionLine {
  readonly id: string;
  readonly holder: HolderCard | null;
  readonly relationshipId: string;
  readonly assetTypeId: string;
  readonly assetTypeName: string;
  readonly quantity: number;
  readonly origin: 'kit' | 'request' | 'manual';
  readonly state: ProvisionState;
  readonly assetId: string | null;
  readonly assetTag: string | null;
  readonly reservedUntil: string | null;
  readonly claimedBy: string | null;
  readonly version: number;
}

export interface ReturnLine {
  readonly id: string;
  readonly holder: HolderCard | null;
  readonly custodyId: string;
  readonly assetTypeName: string;
  readonly tag: string | null;
  readonly dueOn: string;
  readonly overdueDays: number | null;
  readonly state: ReturnDueState;
  readonly trackingReference: string | null;
  readonly claimedBy: string | null;
  readonly version: number;
}

export interface TermLine {
  readonly termVersionId: string;
  readonly deliveryId: string;
  readonly holder: HolderCard | null;
  readonly deliveredAt: string;
  readonly termDocumentId: string | null;
  readonly version: number;
}

export interface RequestLine {
  readonly id: string;
  readonly holder: HolderCard | null;
  readonly assetTypeName: string;
  readonly quantity: number;
  readonly justification: string | null;
  readonly awaitingApproval: boolean;
  readonly requestedAt: string;
}

export interface OccurrenceLine {
  readonly id: string;
  readonly holder: HolderCard | null;
  readonly custodyId: string;
  readonly kind: OccurrenceKind;
  readonly assetTypeName: string;
  readonly tag: string | null;
  readonly occurredOn: string;
  readonly description: string | null;
  readonly version: number;
}

export interface CustodianQueue {
  readonly provide: readonly ProvisionLine[];
  readonly returns: readonly ReturnLine[];
  readonly overdue: readonly CustodyRow[];
  readonly terms: readonly TermLine[];
  readonly requests: readonly RequestLine[];
  readonly occurrences: readonly OccurrenceLine[];
}

export interface MyEquipment {
  readonly linked: boolean;
  readonly relationships: readonly { readonly relationshipId: string; readonly legalEntityId: string }[];
  readonly holding: readonly CustodyRow[];
  readonly returned: readonly {
    readonly id: string;
    readonly assetTypeName: string;
    readonly tag: string | null;
    readonly receivedAt: string;
    readonly condition: Condition | null;
    readonly reason: ReturnReason;
    readonly receiptDocumentId: string | null;
  }[];
  readonly requests: readonly { readonly id: string; readonly assetTypeName: string; readonly quantity: number; readonly state: RequestState; readonly requestedAt: string; readonly version: number }[];
  readonly occurrences: readonly { readonly id: string; readonly kind: OccurrenceKind; readonly assetTypeName: string; readonly occurredOn: string; readonly outcome: OccurrenceOutcome | null }[];
  readonly shippingInstructions: string | null;
  readonly requestable: readonly { readonly id: string; readonly name: string; readonly requiresApproval: boolean }[];
  readonly mayRequest: boolean;
}

export interface EquipmentSettings {
  readonly graceDays: number;
  readonly shippingInstructions: string | null;
  readonly version: number;
}

export type EquipmentAction = 'reserve' | 'deliver' | 'waive' | 'return' | 'dispatch' | 'request' | 'occurrence' | 'resolve' | 'charge' | 'signed_term';

/** What the action is about; each action reads the fields it needs. */
export interface EquipmentActionTarget {
  readonly deliveryId?: string;
  readonly provisionId?: string;
  readonly relationshipId?: string;
  readonly assetTypeId?: string;
  readonly assetId?: string | null;
  readonly quantity?: number;
  readonly custodyId?: string;
  readonly returnDueId?: string;
  readonly occurrenceId?: string;
  readonly version?: number;
  /** For `request`: the relationships the person may ask for (more than one: a choice is shown). */
  readonly relationshipIds?: readonly string[];
  /** For `request`: what may be asked for. */
  readonly requestable?: readonly { readonly id: string; readonly name: string }[];
  /** For `occurrence` by the holder: the items they hold. */
  readonly custodies?: readonly { readonly id: string; readonly label: string }[];
}

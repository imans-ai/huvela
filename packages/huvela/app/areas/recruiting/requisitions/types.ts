/**
 * What the requisition routes answer, as the screens read it (mirrors the server's views; client
 * code never imports `server/`).
 */
export const REQUISITION_STATES = ['draft', 'pending_approval', 'returned', 'authorised', 'rejected', 'cancelled'] as const;
export type RequisitionState = (typeof REQUISITION_STATES)[number];

export const REQUISITION_KINDS = ['new', 'replacement'] as const;
export type RequisitionKind = (typeof REQUISITION_KINDS)[number];

export const PAY_PERIODS = ['hour', 'month', 'year'] as const;
export type PayPeriod = (typeof PAY_PERIODS)[number];

export type SlotState = 'pending' | 'authorised' | 'reserved' | 'consumed' | 'withdrawn';

export type RequisitionAction = 'edit' | 'submit' | 'amend' | 'authorise' | 'cancel' | 'freeze' | 'unfreeze';

export interface Labelled {
  readonly id: string;
  readonly name: string | null;
}

export interface SlotCounts {
  readonly live: number;
  readonly pending: number;
  readonly free: number;
  readonly reserved: number;
  readonly consumed: number;
  readonly withdrawn: number;
  readonly filled: boolean;
}

export interface Budget {
  readonly min: string | null;
  readonly max: string | null;
  readonly currency: string;
  readonly payPeriod: PayPeriod;
}

export interface RequisitionSummary {
  readonly id: string;
  readonly number: string;
  readonly title: string;
  readonly state: RequisitionState;
  readonly frozen: boolean;
  readonly kind: RequisitionKind;
  readonly standing: boolean;
  readonly validUntil: string | null;
  readonly legalEntity: Labelled;
  readonly establishment: Labelled | null;
  readonly unit: Labelled;
  readonly job: Labelled;
  readonly slots: SlotCounts;
  readonly requester: Labelled | null;
  readonly hiringManager: Labelled | null;
  readonly amendmentPending: boolean;
  readonly createdAt: string;
  readonly version: number;
}

export interface Revision {
  readonly revision: number;
  readonly slots: number;
  readonly budget: Budget | null;
  readonly validUntil: string | null;
  readonly materialChanges: readonly string[];
  readonly reason: string | null;
  readonly range: (Budget & { readonly reference: string; readonly version: string }) | null;
  readonly submittedAt: string;
}

export interface SlotLine {
  readonly id: string;
  readonly ordinal: number;
  readonly state: SlotState;
  readonly fte: string;
  readonly replaces: { readonly relationshipId: string; readonly person: Labelled } | 'hidden' | null;
}

export interface RequisitionDetail extends RequisitionSummary {
  readonly justification: string | null;
  readonly relationshipKind: string;
  readonly costCentre: Labelled | null;
  readonly budget: Budget | null;
  readonly frozenReason: string | null;
  readonly cancelledReason: string | null;
  readonly authorisation: { readonly means: 'approval' | 'direct'; readonly at: string | null; readonly revision: number | null } | null;
  readonly approvalCaseId: string | null;
  readonly approvalRequired: boolean;
  readonly revisions: readonly Revision[];
  readonly pendingAmendment: Revision | null;
  readonly slotLines: readonly SlotLine[];
  readonly actions: readonly RequisitionAction[];
}

export interface MyRequisitions {
  readonly mayRequest: boolean;
  readonly requested: readonly RequisitionSummary[];
  readonly awaitingMyDecision: readonly RequisitionSummary[];
}

export interface RequisitionChoices {
  readonly on: string;
  readonly approvalRequired: boolean;
  readonly legalEntities: readonly { readonly id: string; readonly name: string; readonly currency: string }[];
  readonly establishments: readonly { readonly id: string; readonly legalEntityId: string; readonly name: string }[];
  readonly units: readonly { readonly id: string; readonly name: string; readonly depth: number; readonly legalEntityId: string | null }[];
  readonly jobs: readonly { readonly id: string; readonly title: string; readonly legalEntityId: string | null }[];
  readonly costCentres: readonly { readonly id: string; readonly code: string; readonly name: string; readonly legalEntityId: string | null }[];
}

export interface RequisitionResult {
  readonly id: string;
  readonly number: string;
  readonly state: RequisitionState;
  readonly pendingRevision: number | null;
  readonly version: number;
}

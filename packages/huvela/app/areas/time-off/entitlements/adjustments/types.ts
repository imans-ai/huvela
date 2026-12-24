/**
 * The response shapes of the balance-adjustment routes, mirrored for the client (never imported
 * from `server/`).
 */
export type AdjustmentState = 'pending' | 'posted' | 'rejected' | 'withdrawn';
export type AdjustmentKind = 'adjustment' | 'restoration';

export interface AdjustmentView {
  readonly id: string;
  readonly relationshipId: string;
  readonly personId: string;
  readonly personName: string;
  readonly lotId: string;
  readonly absenceTypeCode: string;
  readonly kind: AdjustmentKind;
  readonly state: AdjustmentState;
  readonly quantity: string | null;
  readonly effectiveOn: string | null;
  readonly useBy: string | null;
  readonly reason: string | null;
  readonly restoredLotId: string | null;
  readonly approvalCaseId: string | null;
  readonly version: number;
}

export interface AdjustmentList {
  readonly items: readonly AdjustmentView[];
}

export interface AdjustmentResult {
  readonly id: string;
  readonly kind: AdjustmentKind;
  readonly state: AdjustmentState;
  readonly version: number;
}
